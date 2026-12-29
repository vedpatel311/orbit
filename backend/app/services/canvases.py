"""Canvases: storing them, and turning cards into a page."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.core.errors import Conflict, Invalid, NotFound
from app.models import Canvas, File, Page
from app.services import blocks, pages, search

KIND = "canvas"
# How much of a page its card shows.
BRIEF = 280


def get(db: Session, canvas_id: str) -> Canvas:
    canvas = db.get(Canvas, canvas_id)
    if canvas is None or canvas.deleted_at:
        raise NotFound("This canvas doesn't exist.")
    return canvas


def listing(db: Session) -> list[dict]:
    rows = db.execute(
        select(Canvas.id, Canvas.name, Canvas.updated_at, func.json_array_length(Canvas.cards))
        .where(Canvas.deleted_at.is_(None))
        .order_by(Canvas.updated_at.desc())
    )
    return [{"id": i, "name": n, "updated_at": u, "cards": c} for i, n, u, c in rows]


def describe(db: Session, canvas: Canvas) -> dict:
    wanted = {c["page_id"] for c in canvas.cards if c.get("page_id")}
    rows = db.execute(
        select(Page.id, Page.title, Page.icon, func.substr(Page.plain_text, 1, BRIEF)).where(
            Page.id.in_(wanted), Page.deleted_at.is_(None)
        )
    )
    return {
        "id": canvas.id,
        "name": canvas.name,
        "cards": canvas.cards,
        "links": canvas.links,
        "version": canvas.version,
        "pages": {i: {"title": t, "icon": icon, "text": text} for i, t, icon, text in rows},
    }


def create(db: Session, name: str) -> Canvas:
    canvas = Canvas(name=name.strip())
    db.add(canvas)
    db.flush()
    _index(db, canvas)
    db.commit()
    return canvas


def update(db: Session, canvas_id: str, changes: dict) -> Canvas:
    canvas = get(db, canvas_id)
    if changes.get("name") is not None:
        canvas.name = changes["name"].strip()
    if changes.get("cards") is not None or changes.get("links") is not None:
        if changes.get("version") != canvas.version:
            raise Conflict("This canvas was changed in another window.")
        cards = changes["cards"] if changes.get("cards") is not None else canvas.cards
        links = changes["links"] if changes.get("links") is not None else canvas.links
        _check(db, canvas, cards)
        known = {c["id"] for c in cards}
        canvas.cards = cards
        # A line without both its ends can't be drawn.
        canvas.links = [
            k
            for k in links
            if k["source"] in known and k["target"] in known and k["source"] != k["target"]
        ]
        canvas.version += 1
    _index(db, canvas)
    db.commit()
    return canvas


def _check(db: Session, canvas: Canvas, cards: list[dict]) -> None:
    if len({c["id"] for c in cards}) < len(cards):
        raise Invalid("Two cards have the same id.")
    for kind, key, model in (("page", "page_id", Page), ("image", "file_id", File)):
        if any(c["kind"] == kind and not c.get(key) for c in cards):
            raise Invalid(f"A card for {'a page' if kind == 'page' else 'an image'} is empty.")
        # What was on it before may be gone by now, and stays as it is.
        before = {c.get(key) for c in canvas.cards}
        wanted = {c[key] for c in cards if c.get(key)} - before
        if wanted and len(db.scalars(select(model.id).where(model.id.in_(wanted))).all()) < len(
            wanted
        ):
            raise NotFound("What a card should show doesn't exist.")


def _index(db: Session, canvas: Canvas) -> None:
    body = "\n".join(c["text"] for c in canvas.cards if c["text"].strip())
    search.index(db, KIND, canvas.id, canvas.name, body)


def delete(db: Session, canvas_id: str) -> None:
    canvas = get(db, canvas_id)
    canvas.deleted_at = utcnow()
    search.remove(db, KIND, canvas.id)
    db.commit()


def restore(db: Session, canvas_id: str) -> None:
    canvas = db.get(Canvas, canvas_id)
    if canvas is None or canvas.deleted_at is None:
        raise NotFound("This isn't in the trash.")
    canvas.deleted_at = None
    _index(db, canvas)
    db.commit()


# --- Cards as text -------------------------------------------------------------


def chosen(canvas: Canvas, ids: list[str] | None) -> list[dict]:
    """The chosen cards as they are read: from the top, and from left to right in a row."""
    cards = [c for c in canvas.cards if ids is None or c["id"] in set(ids)]
    return sorted(cards, key=lambda c: (round(c["y"] / 60), c["x"]))


def within(cards: list[dict], group: dict) -> list[dict]:
    """The cards whose middle lies in a group."""
    return [
        c
        for c in cards
        if c["kind"] != "group"
        and group["x"] <= c["x"] + c["w"] / 2 <= group["x"] + group["w"]
        and group["y"] <= c["y"] + c["h"] / 2 <= group["y"] + group["h"]
    ]


def by_group(canvas: Canvas, cards: list[dict]) -> list[tuple[str, list[dict]]]:
    """Sections as the user framed them. Cards outside of any group come first, without a name."""
    left = [c for c in cards if c["kind"] != "group"]
    sections = []
    for group in chosen(canvas, None):
        if group["kind"] == "group" and (inside := within(left, group)):
            sections.append((group["text"].strip() or "Untitled group", inside))
            left = [c for c in left if c not in inside]
    return ([("", left)] if left else []) + sections


def to_page(db: Session, canvas_id: str, sections: list[tuple[str, list[dict]]]) -> Page:
    """A new page that keeps the words of every card."""
    canvas = get(db, canvas_id)
    about = describe(db, canvas)["pages"]
    content = []
    for heading, cards in sections:
        if heading:
            content.append(blocks.make_block("heading", [blocks.text_item(heading)], {"level": 2}))
        for card in cards:
            if card["kind"] == "text":
                content += blocks.from_markdown(card["text"])
            elif card["kind"] == "page" and card["page_id"] in about:
                known = about[card["page_id"]]
                mention = {"pageId": card["page_id"], "title": known["title"] or "Untitled"}
                content.append(
                    blocks.make_block("paragraph", [{"type": "pageMention", "props": mention}])
                )
            elif card["kind"] == "image":
                url = f"/api/v1/files/{card['file_id']}/content"
                content.append(
                    blocks.make_block("image", None, {"url": url, "caption": card["text"]})
                )
    if not content:
        raise Invalid("There is nothing on these cards yet.")
    return pages.create(db, title=canvas.name, content=content)

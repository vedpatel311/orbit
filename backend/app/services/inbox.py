"""The inbox: things are kept as they came, and move only when the user files them."""

import re
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import new_id
from app.core.errors import Conflict, Invalid, NotFound
from app.models import File, InboxItem, Page, ProjectPage, Task
from app.services import blocks as doc
from app.services import causes, pages, projects, tasks
from app.services.files import INLINE

OPEN = ("waiting", "ready")
LINK = re.compile(r"https?://\S+", re.I)
PAGE_TEXT = 40_000


def get(db: Session, item_id: str) -> InboxItem:
    if item := db.get(InboxItem, item_id):
        return item
    raise NotFound("This inbox item doesn't exist any more.")


def listing(db: Session, done: bool = False) -> list[dict]:
    found = db.scalars(
        select(InboxItem)
        .where(InboxItem.status.not_in(OPEN) if done else InboxItem.status.in_(OPEN))
        .order_by(InboxItem.updated_at.desc() if done else InboxItem.created_at.desc())
        .limit(200)
    ).all()
    return [describe(db, item) for item in found]


def describe(db: Session, item: InboxItem) -> dict:
    file = db.get(File, item.file_id) if item.file_id else None
    return {
        **{c.key: getattr(item, c.key) for c in InboxItem.__table__.columns},
        "text": item.text[:3000],
        "text_length": len(item.text),
        "file": file and {k: getattr(file, k) for k in ("id", "name", "mime", "size")},
    }


def count(db: Session) -> int:
    return db.scalar(select(func.count()).where(InboxItem.status.in_(OPEN))) or 0


def add_text(db: Session, text: str) -> InboxItem:
    text = text.strip()
    if not text:
        raise Invalid("Write something first.")
    link = bool(LINK.fullmatch(text))
    title = re.sub(r"^https?://(www\.)?", "", text) if link else text.splitlines()[0]
    return _add(db, kind="link" if link else "text", original=text, title=title[:200])


def add_file(db: Session, file: File) -> InboxItem:
    return _add(db, kind="file", file_id=file.id, title=file.name)


def _add(db: Session, **values: Any) -> InboxItem:
    item = InboxItem(id=new_id(), token=new_id(), **values)
    db.add(item)
    causes.happened(db, "inbox_added", item.id, item.title or item.original[:80])
    db.commit()
    return item


def read_again(db: Session, item: InboxItem, **changes: Any) -> None:
    for name, value in changes.items():
        setattr(item, name, value)
    item.status, item.token, item.attempts = "waiting", new_id(), 0
    item.suggestion = item.problem = None
    db.commit()


def file_away(db: Session, item_id: str, choice: dict[str, Any]) -> InboxItem:
    """Creates what the user accepted, all of it or nothing."""
    item = get(db, item_id)
    if item.status not in OPEN:
        raise Conflict("This has been dealt with already.")
    project_id = choice["project_id"]
    if project_id:
        projects.get(db, project_id)
    title = choice["title"].strip() or item.title
    made: list[dict[str, str]] = []
    page: Page | None = None
    if choice["kind"] == "page":
        page = pages.create(
            db, title=title, content=_content(db, item, choice["summary"]), commit=False
        )
        made.append({"kind": "page", "id": page.id, "title": title})
        if project_id:
            db.add(ProjectPage(project_id=project_id, page_id=page.id))
    wanted = list(choice["tasks"])
    if choice["kind"] == "task":
        details = [choice["summary"], item.original if item.original.strip() != title else ""]
        wanted.insert(
            0,
            {
                "title": title,
                "due_date": choice["due_date"],
                "description": "\n\n".join(filter(None, details)),
                "tags": choice["tags"],
            },
        )
    for values in wanted:
        task = tasks.create(
            db,
            {
                **values,
                "project_id": project_id,
                "page_ids": [page.id] if page else [],
            },
            commit=False,
        )
        made.append({"kind": "task", "id": task.id, "title": task.title})
    if not made:
        raise Invalid("There is nothing to file.")
    item.status, item.filed_as = "filed", made
    db.commit()
    return item


def _content(db: Session, item: InboxItem, summary: str) -> list[dict]:
    content: list[dict] = []
    if summary.strip():
        content += doc.from_markdown(summary)
    if item.kind == "link":
        link = {"type": "link", "href": item.original, "content": [doc.text_item(item.original)]}
        content.append(doc.make_block("paragraph", [link]))
    elif item.kind == "text":
        content += doc.from_markdown(item.original)
    elif file := db.get(File, item.file_id):
        kind = "image" if file.mime.startswith("image/") and file.mime in INLINE else "file"
        url = f"/api/v1/files/{file.id}/content"
        content.append(doc.make_block(kind, None, {"url": url, "name": file.name}))
    if text := item.text.strip():
        where = "the linked page" if item.kind == "link" else "the file"
        content.append(
            doc.make_block("heading", [doc.text_item(f"Text from {where}")], {"level": 2})
        )
        if item.kind == "file" and text.startswith("| "):
            content += doc.from_markdown(text)
        else:
            # Someone else's text: kept literally, one paragraph a line, not read as Markdown.
            content += [
                doc.make_block("paragraph", [doc.text_item(line)])
                for line in text[:PAGE_TEXT].splitlines()
                if line.strip()
            ]
    return content


def undo(db: Session, item_id: str) -> InboxItem:
    """Back into the inbox. What filing created goes to the trash, where it can be recovered."""
    item = get(db, item_id)
    if item.status in OPEN:
        return item
    made = list(item.filed_as)
    item.status, item.filed_as = "ready" if item.suggestion else "waiting", []
    db.commit()
    for thing in made:
        model, remove = (Page, pages.trash) if thing["kind"] == "page" else (Task, tasks.remove)
        found = db.get(model, thing["id"])
        if found and found.deleted_at is None:
            remove(db, found.id)
    return item


def archive(db: Session, item_id: str) -> InboxItem:
    item = get(db, item_id)
    if item.status not in OPEN:
        raise Conflict("This has been dealt with already.")
    item.status = "archived"
    db.commit()
    return item


def delete(db: Session, item_id: str) -> None:
    item = get(db, item_id)
    if item.status in OPEN:
        raise Conflict("Archive this first, then delete it.")
    db.delete(item)
    db.commit()

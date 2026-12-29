"""What the model does with a canvas. It only suggests; the user's canvas is changed by the user.

The model answers with card numbers, so it can't change or invent what a card says.
"""

import re

from pydantic import BaseModel, Field

from app.ai.provider import complete_as
from app.ai.runtime import AiRuntime
from app.core.errors import Invalid
from app.models import Canvas
from app.services import canvases, pages
from app.services.search import STOP_WORDS

MOST_CARDS = 40
MOST_TEXT = 9000


class Subject(BaseModel):
    card: int
    subject: str = Field(max_length=40)


class Group(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    cards: list[int] = Field(max_length=MOST_CARDS)


class Groups(BaseModel):
    # Saying what each card is about first keeps unlike cards apart.
    subjects: list[Subject] = Field(max_length=MOST_CARDS)
    groups: list[Group] = Field(max_length=10)


class Pair(BaseModel):
    first: int
    second: int
    how: str = Field(max_length=30)


class Pairs(BaseModel):
    pairs: list[Pair] = Field(max_length=12)


class Concept(BaseModel):
    card: int
    concept: str = Field(min_length=2, max_length=50)


class Concepts(BaseModel):
    concepts: list[Concept] = Field(max_length=20)


class MapBranch(BaseModel):
    topic: str = Field(min_length=1, max_length=60)
    points: list[str] = Field(max_length=6)


class PageMap(BaseModel):
    branches: list[MapBranch] = Field(max_length=8)


def _read(ai: AiRuntime, canvas_id: str, ids: list[str] | None, least: int) -> tuple:
    """The cards with something to read, as text for the model, and their own text."""
    with ai.database.read_session() as db:
        canvas: Canvas = canvases.get(db, canvas_id)
        about = canvases.describe(db, canvas)["pages"]
        cards, lines = [], []
        for card in canvases.chosen(canvas, ids):
            text = card["text"]
            if card["kind"] == "page":
                known = about.get(card["page_id"])
                text = f"{known['title']}: {known['text']}" if known else ""
            text = " ".join(text.split())
            if card["kind"] in ("text", "page") and text:
                cards.append(card)
                lines.append(text)
    if len(cards) < least:
        raise Invalid(
            "Write something on a card first."
            if least == 1
            else f"This needs at least {least} cards with something on them."
        )
    if len(cards) > MOST_CARDS:
        raise Invalid(f"Choose at most {MOST_CARDS} cards at a time.")
    each = MOST_TEXT // len(cards)
    return cards, "\n".join(f"[{n}] {t[:each]}" for n, t in enumerate(lines, 1)), lines


def _ask(ai: AiRuntime, rules: str, text: str, shape: type[BaseModel], tokens: int):
    messages = [{"role": "system", "content": rules}, {"role": "user", "content": text}]
    return complete_as(ai.provider(), messages, shape, tokens)


def _share(cards: list[dict], numbered: list[tuple[str, list[int]]]) -> list[tuple[str, list]]:
    """Cards by their numbers. Each goes in the first place that claims it."""
    used, out = set(), []
    for name, numbers in numbered:
        mine = [n for n in dict.fromkeys(numbers) if 1 <= n <= len(cards) and n not in used]
        used.update(mine)
        if mine:
            out.append((" ".join(name.split()), [cards[n - 1] for n in mine]))
    return out


def group(ai: AiRuntime, canvas_id: str, ids: list[str] | None) -> list[dict]:
    cards, text, _ = _read(ai, canvas_id, ids, 3)
    found = _ask(
        ai,
        "Sort the numbered cards into groups.\n"
        "subjects: for every card in turn, the part of life or work it is about, in one or two"
        " words.\n"
        "groups: two to six groups of cards with the same or close subjects. Put every card in"
        " exactly one group. Name each group in one to three words that fit all its cards.",
        text,
        Groups,
        1800,
    )
    groups = _share(cards, [(g.name, g.cards) for g in found.groups])
    if len(groups) < 2:
        raise Invalid("The model found no useful groups in these cards.")
    return [{"name": name, "cards": [c["id"] for c in mine]} for name, mine in groups]


def connect(ai: AiRuntime, canvas_id: str, ids: list[str] | None) -> list[dict]:
    cards, text, _ = _read(ai, canvas_id, ids, 2)
    with ai.database.read_session() as db:
        links = canvases.get(db, canvas_id).links
    known = {frozenset((k["source"], k["target"])) for k in links}
    found = _ask(
        ai,
        "Go through the numbered cards one by one. For each, find the other cards it is directly"
        " related to: one is an example of, causes, supports, explains or needs the other."
        " Leave out pairs that only share a broad subject."
        " how: a verb phrase of one to three words, like a label on an arrow from first to second.",
        text,
        Pairs,
        900,
    )
    out = []
    for pair in found.pairs:
        if not (1 <= pair.first <= len(cards) and 1 <= pair.second <= len(cards)):
            continue
        a, b = cards[pair.first - 1]["id"], cards[pair.second - 1]["id"]
        if a == b or frozenset((a, b)) in known:
            continue
        known.add(frozenset((a, b)))
        out.append({"source": a, "target": b, "label": " ".join(pair.how.split())})
    return out


def concepts(ai: AiRuntime, canvas_id: str, ids: list[str] | None) -> list[dict]:
    cards, text, lines = _read(ai, canvas_id, ids, 1)
    found = _ask(
        ai,
        "List the key terms in the numbered cards: names of ideas, methods, people or things, as"
        " they would stand in the index of a book. A term is one to three words, never a sentence."
        " Give the number of the card it is in. List each term once.",
        text,
        Concepts,
        900,
    )
    seen, out = set(), []
    for c in found.concepts:
        words = " ".join(c.concept.split())
        if not 1 <= c.card <= len(cards) or words.casefold() in seen:
            continue
        # A whole card is not a concept in it.
        if len(words.split()) <= 5 and _said(words, lines[c.card - 1]):
            seen.add(words.casefold())
            out.append({"text": words, "parent": cards[c.card - 1]["id"]})
    return out


def mind_map(ai: AiRuntime, page_id: str) -> dict:
    with ai.database.read_session() as db:
        page = pages.get(db, page_id)
        title, text = page.title or "Untitled", page.plain_text
    if len(text.split()) < 20:
        raise Invalid("This page is too short for a mind map.")
    found = _ask(
        ai,
        "Make a mind map of the user's page. topic: a main part of the page, in one to five words."
        " points: what the page says about it, each in at most eight words and in the page's own"
        " words. Use between two and seven topics. Add nothing that isn't in the page.",
        f"{title}\n\n{text[:MOST_TEXT]}",
        PageMap,
        1200,
    )
    branches = []
    for b in found.branches:
        points = [" ".join(p.split()) for p in b.points if _said(p, text)]
        if points or _said(b.topic, text):
            branches.append({"text": " ".join(b.topic.split()), "children": points})
    if not branches:
        raise Invalid("The model found nothing to map in this page.")
    return {"title": title, "branches": branches}


def _said(words: str, source: str) -> bool:
    """Most of the words that carry meaning are in the source, in some form."""

    def stems(text: str) -> set[str]:
        found = re.findall(r"\w+", text.lower())
        return {w[:5] for w in found if w not in STOP_WORDS}

    mine = stems(words)
    return bool(mine) and len(mine & stems(source)) >= len(mine) * 0.6


def sections(ai: AiRuntime, canvas_id: str, ids: list[str] | None) -> list[tuple[str, list]]:
    """The cards sorted under headings, for a page. The words of the cards are not touched."""
    groups = group(ai, canvas_id, ids)
    with ai.database.read_session() as db:
        cards = canvases.chosen(canvases.get(db, canvas_id), ids)
    by_id = {c["id"]: c for c in cards}
    placed = {i for g in groups for i in g["cards"]}
    # Images and forgotten cards are kept too.
    rest = [c for c in cards if c["kind"] != "group" and c["id"] not in placed]
    found = [(g["name"], [by_id[i] for i in g["cards"] if i in by_id]) for g in groups]
    return found + ([("More", rest)] if rest else [])

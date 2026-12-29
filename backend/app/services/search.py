"""Search by keyword (SQLite FTS5) and, when the model is ready, by meaning.

Callers keep the index up to date inside their own transaction.
"""

import math
import re
from collections.abc import Iterable
from datetime import datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.models import CalendarEvent, Canvas, DatabaseRecord, File, Page, Project, Task
from app.services import semantic
from app.services.semantic import SemanticIndex

# Matches are wrapped in control characters, so clients can highlight without HTML.
MARK_START, MARK_END = "\x02", "\x03"

MODELS = {
    "page": Page,
    "task": Task,
    "project": Project,
    "event": CalendarEvent,
    "record": DatabaseRecord,
    "canvas": Canvas,
    "file": File,
}
# Reciprocal rank fusion: a result's place in each list counts, not the lists' unlike scores.
RANK_OFFSET = 60
# Below this similarity, passages are mostly unrelated. Chosen in evaluations/.
LEAST_SIMILAR = 0.25
# An item with only some of the words says less than one with all of them. Chosen there too.
LOOSE_WEIGHT = 0.5
CANDIDATES = 40

STOP_WORDS = frozenset(
    re.findall(
        r"\w+",
        "a about an and are as at be been by can did do does for from had has have how i in is it"
        " its me my of on or our should that the their them there these this to was we were what"
        " when where which who why will with would you your",
    )
)


# Asking the text index for an item by its id would read all of it.
ITS_ROW = "rowid = (SELECT row FROM search_rows WHERE kind = :k AND entity_id = :i)"


def index(db: Session, kind: str, entity_id: str, title: str, body: str) -> None:
    _drop(db, kind, entity_id)
    added = db.execute(
        text("INSERT INTO search_index(kind, entity_id, title, body) VALUES (:k, :i, :t, :b)"),
        {"k": kind, "i": entity_id, "t": title, "b": body},
    )
    db.execute(
        text("INSERT INTO search_rows(kind, entity_id, row) VALUES (:k, :i, :r)"),
        {"k": kind, "i": entity_id, "r": added.lastrowid},
    )
    semantic.enqueue(db, kind, entity_id)


def remove(db: Session, kind: str, entity_id: str) -> None:
    _drop(db, kind, entity_id)
    semantic.forget(db, kind, entity_id)


def _drop(db: Session, kind: str, entity_id: str) -> None:
    item = {"i": entity_id, "k": kind}
    db.execute(text(f"DELETE FROM search_index WHERE {ITS_ROW}"), item)  # noqa: S608
    db.execute(text("DELETE FROM search_rows WHERE kind = :k AND entity_id = :i"), item)


def body(db: Session, kind: str, entity_id: str) -> str:
    return (
        db.scalar(
            text(f"SELECT body FROM search_index WHERE {ITS_ROW}"),  # noqa: S608
            {"i": entity_id, "k": kind},
        )
        or ""
    )


def entry(db: Session, kind: str, entity_id: str) -> tuple[str, str] | None:
    row = db.execute(
        text(f"SELECT title, body FROM search_index WHERE {ITS_ROW}"),  # noqa: S608
        {"i": entity_id, "k": kind},
    ).first()
    return tuple(row) if row else None


def words_in(raw: str, most: int | None = 32) -> list[str]:
    return re.findall(r"\w+", raw.lower(), flags=re.UNICODE)[:most]


def content_words(raw: str) -> list[str]:
    words = words_in(raw)
    return [w for w in words if w not in STOP_WORDS] or words


def fts_query(words: Iterable[str], any_word: bool = False) -> str | None:
    """A safe FTS5 query: words are quoted, and match by prefix."""
    return (" OR " if any_word else " ").join(f'"{w}"*' for w in words) or None


def _keyword(db: Session, query: str | None, kinds: list[str] | None, limit: int) -> list[dict]:
    if not query:
        return []
    params = {"q": query, "limit": limit, "s": MARK_START, "e": MARK_END}
    kind_filter = ""
    if kinds:
        names = [f"k{i}" for i in range(len(kinds))]
        params |= dict(zip(names, kinds, strict=True))
        kind_filter = f"AND kind IN ({', '.join(':' + n for n in names)})"
    rows = db.execute(
        text(
            # Only generated parameter names are interpolated, never user text.
            f"""SELECT kind, entity_id, title,
                       highlight(search_index, 2, :s, :e) AS title_marked,
                       snippet(search_index, 3, :s, :e, '…', 18) AS snippet,
                       bm25(search_index, 0, 0, 6.0, 1.0) AS rank
                FROM search_index WHERE search_index MATCH :q {kind_filter}
                ORDER BY rank LIMIT :limit"""  # noqa: S608
        ),
        params,
    )
    return [{**row._mapping, "match": "keyword"} for row in rows]


def keyword_search(db: Session, raw: str, kinds: list[str] | None = None, limit: int = 20):
    """Items holding every word; if there are few, then those holding any of the telling words."""
    hits = _keyword(db, fts_query(words_in(raw)), kinds, limit)
    if len(hits) < min(limit, 5):
        seen = {(h["kind"], h["entity_id"]) for h in hits}
        looser = _keyword(db, fts_query(content_words(raw), any_word=True), kinds, limit)
        hits += [{**h, "loose": True} for h in looser if (h["kind"], h["entity_id"]) not in seen]
    return hits[:limit]


def search(
    db: Session,
    raw: str,
    kinds: list[str] | None = None,
    limit: int = 20,
    index: SemanticIndex | None = None,
    least: float = LEAST_SIMILAR,
) -> list[dict]:
    """Keyword and meaning combined. Without a model this is keyword search."""
    hits = {(h["kind"], h["entity_id"]): h for h in keyword_search(db, raw, kinds, CANDIDATES)}
    scores = {
        key: (LOOSE_WEIGHT if hit.pop("loose", False) else 1) / (RANK_OFFSET + n)
        for n, (key, hit) in enumerate(hits.items())
    }
    if index and len(raw.strip()) > 2:
        matches = index.nearest(db, raw, CANDIDATES, least, kinds)
        best = {}
        for m in matches:
            best.setdefault((m.kind, m.entity_id), m)
        titles = _titles(db, [key for key in best if key not in hits])
        for n, (key, m) in enumerate(best.items()):
            if key not in hits:
                if key not in titles:
                    continue
                title = titles[key]
                hits[key] = {
                    "kind": m.kind,
                    "entity_id": m.entity_id,
                    "title": title,
                    "title_marked": title,
                    "snippet": " ".join(m.text.split())[:180],
                    "match": "meaning",
                }
            scores[key] = scores.get(key, 0) + 1 / (RANK_OFFSET + n)
    changed = _changed(db, hits)
    now = utcnow()
    for key in scores:
        if key in changed:
            # Worth about one place in a list for something edited today, fading over a month.
            age = max((now - changed[key]).total_seconds() / 86400, 0)
            scores[key] += 0.0003 * math.exp(-age / 30)
    return [hits[key] for key in sorted(scores, key=lambda k: -scores[k])[:limit]]


def _titles(db: Session, keys: list[tuple[str, str]]) -> dict[tuple[str, str], str]:
    found = {}
    for kind, entity_id in keys:
        title = db.scalar(
            text(f"SELECT title FROM search_index WHERE {ITS_ROW}"),  # noqa: S608
            {"i": entity_id, "k": kind},
        )
        if title is not None:
            found[kind, entity_id] = title
    return found


def _changed(db: Session, keys: Iterable[tuple[str, str]]) -> dict[tuple[str, str], datetime]:
    by_kind: dict[str, list[str]] = {}
    for kind, entity_id in keys:
        by_kind.setdefault(kind, []).append(entity_id)
    return {
        (kind, i): at
        for kind, ids in by_kind.items()
        if (m := MODELS.get(kind))
        for i, at in db.execute(select(m.id, m.updated_at).where(m.id.in_(ids)))
    }

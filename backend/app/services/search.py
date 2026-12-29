"""Keyword search over SQLite FTS5. Callers update it inside their own transaction."""

import re

from sqlalchemy import text
from sqlalchemy.orm import Session

# Matches are wrapped in control characters, so clients can highlight without HTML.
MARK_START, MARK_END = "\x02", "\x03"


def index(db: Session, kind: str, entity_id: str, title: str, body: str) -> None:
    remove(db, kind, entity_id)
    db.execute(
        text("INSERT INTO search_index(kind, entity_id, title, body) VALUES (:k, :i, :t, :b)"),
        {"k": kind, "i": entity_id, "t": title, "b": body},
    )


def remove(db: Session, kind: str, entity_id: str) -> None:
    db.execute(
        text("DELETE FROM search_index WHERE entity_id = :i AND kind = :k"),
        {"i": entity_id, "k": kind},
    )


def fts_query(raw: str) -> str | None:
    """Turn user text into a safe FTS5 query: every word must match, by prefix."""
    words = re.findall(r"\w+", raw, flags=re.UNICODE)[:16]
    return " ".join(f'"{w}"*' for w in words) or None


def search(db: Session, raw: str, kinds: list[str] | None = None, limit: int = 20) -> list[dict]:
    query = fts_query(raw)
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
    return [dict(row._mapping) for row in rows]

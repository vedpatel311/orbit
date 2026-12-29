"""Passages and their vectors: how text is split, kept up to date and compared."""

import hashlib
import re
import textwrap
import threading
from dataclasses import dataclass

import numpy as np
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.ai.embedder import Embedder
from app.core.db import Database, new_id
from app.models import Chunk, IndexTask

# The model reads about 256 word pieces. Longer passages would be cut off silently.
PASSAGE_CHARS = 800
OVERLAP_CHARS = 160
BATCH = 16


def split(body: str) -> list[str]:
    """Pack whole lines into passages; a short last line is repeated so context carries over."""
    pieces: list[str] = []
    for line in filter(None, (line.strip() for line in body.splitlines())):
        pieces += [line] if len(line) <= PASSAGE_CHARS else _split_line(line)
    passages: list[str] = []
    current: list[str] = []
    size = 0
    for piece in pieces:
        if current and size + len(piece) > PASSAGE_CHARS:
            passages.append("\n".join(current))
            current = [current[-1]] if len(current[-1]) <= OVERLAP_CHARS else []
            size = sum(len(c) + 1 for c in current)
        current.append(piece)
        size += len(piece) + 1
    if current:
        passages.append("\n".join(current))
    return passages


def _split_line(line: str) -> list[str]:
    parts: list[str] = []
    for sentence in re.split(r"(?<=[.!?])\s+", line):
        for piece in textwrap.wrap(sentence, PASSAGE_CHARS):
            if parts and len(parts[-1]) + len(piece) < PASSAGE_CHARS:
                parts[-1] += " " + piece
            else:
                parts.append(piece)
    return parts


def _digest(model: str, title: str, passage: str) -> str:
    return hashlib.sha256(f"{model}\0{title}\0{passage}".encode()).hexdigest()


def enqueue(db: Session, kind: str, entity_id: str) -> None:
    db.execute(
        text("INSERT OR REPLACE INTO index_queue(kind, entity_id, token) VALUES (:k, :i, :t)"),
        {"k": kind, "i": entity_id, "t": new_id()},
    )


def forget(db: Session, kind: str, entity_id: str) -> None:
    for model in (Chunk, IndexTask):
        db.execute(delete(model).where(model.kind == kind, model.entity_id == entity_id))


@dataclass
class Match:
    chunk_id: str
    kind: str
    entity_id: str
    text: str
    score: float


class SemanticIndex:
    """Owns the vectors. They are few enough to compare in memory: 10,000 take 15 MB."""

    def __init__(self, embedder: Embedder):
        self.embedder = embedder
        self._lock = threading.Lock()
        self._version = 0
        self._cached: tuple[int, list[str], np.ndarray] | None = None

    def progress(self, db: Session) -> dict[str, int]:
        return {
            "passages": db.scalar(select(func.count()).select_from(Chunk)) or 0,
            "waiting": db.scalar(select(func.count()).select_from(IndexTask)) or 0,
        }

    def rebuild(self, db: Session) -> None:
        db.execute(delete(Chunk))
        db.execute(
            text(
                "INSERT OR REPLACE INTO index_queue(kind, entity_id, token)"
                " SELECT kind, entity_id, lower(hex(randomblob(16))) FROM search_index"
            )
        )
        db.commit()
        self._version += 1

    def step(self, database: Database) -> bool:
        """Bring one batch up to date. Returns whether there was anything to do."""
        with database.read_session() as db:
            tasks = db.scalars(select(IndexTask).limit(BATCH)).all()
            if not tasks or not self.embedder.warm():
                return False
            work = [(t, *self._plan(db, t)) for t in tasks]
        # No transaction is open here: making vectors is slow.
        missing = {
            d: (title, p) for _, title, plan, known in work for d, p in plan if d not in known
        }
        fresh: dict[str, bytes] = {}
        if missing:
            rows = self.embedder.encode([f"{title}\n{p}" for title, p in missing.values()])
            fresh = {d: row.tobytes() for d, row in zip(missing, rows, strict=True)}
        with database.write_session() as db:
            for task, _, plan, known in work:
                current = db.get(IndexTask, (task.kind, task.entity_id))
                if current is None or current.token != task.token:
                    continue  # Changed or removed meanwhile; the newer entry covers it.
                forget(db, task.kind, task.entity_id)
                db.add_all(
                    Chunk(
                        kind=task.kind,
                        entity_id=task.entity_id,
                        ordinal=n,
                        text=passage,
                        digest=digest,
                        vector=fresh.get(digest) or known[digest],
                    )
                    for n, (digest, passage) in enumerate(plan)
                )
            db.commit()
        self._version += 1
        return True

    def _plan(self, db: Session, task: IndexTask):
        row = db.execute(
            text("SELECT title, body FROM search_index WHERE entity_id = :i AND kind = :k"),
            {"i": task.entity_id, "k": task.kind},
        ).first()
        if row is None:
            return "", [], {}
        title, body = row
        plan = [(_digest(self.embedder.name, title, p), p) for p in split(body) or [""]]
        known = db.execute(
            select(Chunk.digest, Chunk.vector).where(
                Chunk.kind == task.kind, Chunk.entity_id == task.entity_id
            )
        )
        return title, plan, dict(known.all())

    def matrix(self, db: Session) -> tuple[list[str], np.ndarray]:
        """Every passage id with its vector, one row each."""
        with self._lock:
            version = self._version
            if self._cached is None or self._cached[0] != version:
                rows = db.execute(select(Chunk.id, Chunk.vector)).all()
                vectors = np.frombuffer(b"".join(v for _, v in rows), dtype=np.float32)
                shaped = vectors.reshape(len(rows), -1) if rows else np.empty((0, 0), np.float32)
                self._cached = (version, [i for i, _ in rows], shaped)
            return self._cached[1], self._cached[2]

    def nearest(
        self, db: Session, query: str, limit: int, least: float, kinds: list[str] | None = None
    ) -> list[Match]:
        """The passages closest in meaning, best first. Empty when the model isn't ready."""
        if not self.embedder.warm():
            return []
        ids, vectors = self.matrix(db)
        if not ids:
            return []
        scores = vectors @ self.embedder.encode([query])[0]
        order = np.argsort(-scores)[: limit * 4]
        wanted = {ids[i]: float(scores[i]) for i in order if scores[i] >= least}
        # Passages deleted since the matrix was read simply aren't found here.
        found = db.scalars(select(Chunk).where(Chunk.id.in_(wanted))).all()
        matches = [
            Match(c.id, c.kind, c.entity_id, c.text, wanted[c.id])
            for c in found
            if not kinds or c.kind in kinds
        ]
        return sorted(matches, key=lambda m: -m.score)[:limit]

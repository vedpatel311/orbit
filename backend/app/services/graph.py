"""The knowledge graph: what the user connected, and apart from it what Orbit thinks is related."""

import math
import re
from collections import Counter, defaultdict

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.orm import Session, defer

from app.models import (
    Dismissal,
    EntityTag,
    Page,
    PageConnection,
    PageLink,
    Project,
    ProjectPage,
    Tag,
)
from app.services import search
from app.services.connections import LEAST_RELATED, LEAST_TEXT
from app.services.semantic import SemanticIndex

MOST_PAGES = 400
# Suggested edges per page, so that the picture stays readable.
PER_PAGE = 2
# Pages join a topic while they are this alike on average.
LEAST_TOGETHER = 0.2
# Too common to name a topic, though fine to search for.
DULL = frozenset(
    re.findall(
        r"\w+",
        "after also another around back because before being both each even every first good into"
        " just last like made make many more most much need next only other over same some still"
        " such than then they through until very well while without",
    )
)


def build(db: Session, index: SemanticIndex | None) -> dict:
    rows = db.scalars(
        select(Page)
        .options(defer(Page.content))
        .where(Page.deleted_at.is_(None))
        .order_by(Page.updated_at.desc())
        .limit(MOST_PAGES)
    )
    pages = {p.id: p for p in rows}
    count = db.scalar(select(func.count()).select_from(Page).where(Page.deleted_at.is_(None)))
    nodes = [
        {"id": p.id, "kind": "page", "title": p.title or "Untitled", "icon": p.icon}
        for p in pages.values()
    ]
    edges: dict[tuple[str, str], dict] = {}

    def join(a: str, b: str, kind: str, **more) -> None:
        # The first, most telling reason wins when two things are connected in several ways.
        if a != b:
            edges.setdefault(
                (min(a, b), max(a, b)), {"source": a, "target": b, "kind": kind} | more
            )

    for source, target in db.execute(select(PageLink.source_id, PageLink.target_id)):
        if source in pages and target in pages:
            join(source, target, "link")
    for a, b in db.execute(select(PageConnection.first_id, PageConnection.second_id)):
        if a in pages and b in pages:
            join(a, b, "connected")
    for page in pages.values():
        if page.parent_id in pages:
            join(page.parent_id, page.id, "inside")

    projects = db.scalars(select(Project).where(Project.deleted_at.is_(None))).all()
    nodes += [{"id": p.id, "kind": "project", "title": p.name, "color": p.color} for p in projects]
    known = {p.id for p in projects}
    for project_id, page_id in db.execute(select(ProjectPage.project_id, ProjectPage.page_id)):
        if project_id in known and page_id in pages:
            join(project_id, page_id, "project")

    tagged = defaultdict(list)
    for tag_id, name, page_id in db.execute(
        select(Tag.id, Tag.name, EntityTag.entity_id)
        .join(EntityTag, EntityTag.tag_id == Tag.id)
        .where(EntityTag.kind == "page")
    ):
        if page_id in pages:
            tagged[tag_id, name].append(page_id)
    for (tag_id, name), ids in tagged.items():
        nodes.append({"id": tag_id, "kind": "tag", "title": name})
        for page_id in ids:
            join(page_id, tag_id, "tag")

    topics = []
    if index is not None:
        ids, directions = _comparable(index, db, pages)
        turned_down = {
            (page_id, other)
            for page_id, other in db.execute(
                select(Dismissal.page_id, Dismissal.value).where(Dismissal.kind == "page")
            )
        }
        for a, b, score in _alike(ids, directions):
            if (a, b) not in turned_down:
                join(a, b, "suggested", score=round(score, 2))
        topics = _topics(ids, directions, pages)
    return {
        "nodes": nodes,
        "edges": list(edges.values()),
        "topics": topics,
        "left_out": count - len(pages),
    }


def _comparable(index: SemanticIndex, db: Session, pages: dict[str, Page]):
    ids, directions = index.pages(db)
    rows = [n for n, i in enumerate(ids) if i in pages and len(pages[i].plain_text) >= LEAST_TEXT]
    return [ids[n] for n in rows], directions[rows]


def _alike(ids: list[str], directions: np.ndarray):
    if len(ids) < 2:
        return
    scores = directions @ directions.T
    np.fill_diagonal(scores, -1)
    for n, row in enumerate(scores):
        for other in np.argsort(-row)[:PER_PAGE]:
            if row[other] >= LEAST_RELATED:
                yield ids[n], ids[other], float(row[other])


def _topics(ids: list[str], directions: np.ndarray, pages: dict[str, Page]) -> list[dict]:
    """Groups of pages about the same thing, named by the words that set each group apart."""
    groups = cluster(ids, directions)
    words = {i: _words(pages[i]) for i in ids}
    everywhere = Counter(w for found in words.values() for w in found)
    topics = []
    for members in groups:
        inside = Counter(w for i in members for w in words[i])
        # Words that several of these pages share and few others have.
        ranked = sorted(
            (w for w in inside if inside[w] > 1),
            key=lambda w: (-inside[w] * math.log(1 + len(ids) / everywhere[w]), w),
        )
        topics.append(
            {
                "name": ", ".join(ranked[:3]) or pages[members[0]].title or "Untitled",
                "page_ids": members,
            }
        )
    return sorted(topics, key=lambda t: -len(t["page_ids"]))


def cluster(ids: list[str], directions: np.ndarray, least: float | None = None) -> list[list[str]]:
    if len(ids) < 4:
        return []
    try:
        from sklearn.cluster import AgglomerativeClustering
    except ImportError:
        return []
    labels = AgglomerativeClustering(
        n_clusters=None,
        metric="cosine",
        linkage="average",
        distance_threshold=1 - (LEAST_TOGETHER if least is None else least),
    ).fit_predict(directions)
    groups = defaultdict(list)
    for page_id, label in zip(ids, labels, strict=True):
        groups[label].append(page_id)
    return [members for members in groups.values() if len(members) > 1]


def _words(page: Page) -> set[str]:
    found = search.words_in(f"{page.title} {page.plain_text}", None)
    return {
        w for w in found if len(w) > 3 and not w.isdigit() and w not in search.STOP_WORDS | DULL
    }

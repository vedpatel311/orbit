"""Pages: hierarchy, saving with conflict detection, revisions, trash and links."""

from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, defer

from app.core.db import new_id, utcnow
from app.core.errors import Conflict, Invalid, NotFound
from app.models import EntityTag, File, Page, PageLink, PageRevision
from app.services import blocks as doc
from app.services import causes, search, tags

REVISION_INTERVAL = timedelta(minutes=5)
MAX_REVISIONS = 200


def get(db: Session, page_id: str, include_deleted: bool = False) -> Page:
    page = db.get(Page, page_id)
    if page is None or (page.deleted_at and not include_deleted):
        raise NotFound("This page doesn't exist or is in the trash.")
    return page


def tree(db: Session) -> list[Page]:
    query = select(Page).options(defer(Page.content), defer(Page.plain_text))
    return list(db.scalars(query.where(Page.deleted_at.is_(None)).order_by(Page.position)))


def _siblings(db: Session, parent_id: str | None) -> list[Page]:
    query = select(Page).options(defer(Page.content), defer(Page.plain_text))
    return list(
        db.scalars(
            query.where(Page.parent_id == parent_id, Page.deleted_at.is_(None)).order_by(
                Page.position, Page.created_at
            )
        )
    )


def _next_position(db: Session, parent_id: str | None) -> int:
    top = db.scalar(select(func.max(Page.position)).where(Page.parent_id == parent_id))
    return 0 if top is None else top + 1


def _sync_derived(db: Session, page: Page) -> None:
    """Refresh what is computed from content: plain text, search index and links."""
    page.plain_text = doc.to_plain_text(page.content)
    db.flush()
    reindex(db, page)
    db.execute(delete(PageLink).where(PageLink.source_id == page.id))
    wanted = doc.linked_page_ids(page.content) - {page.id}
    if wanted:
        for target in db.scalars(select(Page.id).where(Page.id.in_(wanted))):
            db.add(PageLink(source_id=page.id, target_id=target))


def reindex(db: Session, page: Page) -> None:
    names = tags.for_entities(db, "page", [page.id])[page.id]
    # Tags are part of the text, so searching for "#home" finds the page.
    marked = " ".join(f"#{name}" for name in names)
    search.index(db, "page", page.id, page.title, f"{page.plain_text}\n{marked}".strip())


def create(
    db: Session,
    *,
    title: str = "",
    parent_id: str | None = None,
    content: list | None = None,
    icon: str | None = None,
    commit: bool = True,
) -> Page:
    if parent_id:
        get(db, parent_id)
    page = Page(
        id=new_id(),
        title=title,
        parent_id=parent_id,
        icon=icon,
        content=doc.validate(content or []),
        position=_next_position(db, parent_id),
    )
    db.add(page)
    _sync_derived(db, page)
    if commit:
        db.commit()
    return page


def save(
    db: Session,
    page_id: str,
    *,
    base_version: int,
    title: str | None = None,
    content: list[Any] | None = None,
    keep_replaced: bool = False,
) -> Page:
    """Save an edit. Refuses if the page changed since the client loaded it."""
    page = get(db, page_id)
    if base_version != page.version:
        raise Conflict(
            "This page was changed somewhere else since you opened it.",
            {"current_version": page.version},
        )
    new_title = page.title if title is None else title
    new_content = page.content if content is None else doc.validate(content)
    if new_title == page.title and new_content == page.content:
        return page
    if keep_replaced:
        snapshot(db, page, "conflict")
    else:
        _maybe_snapshot(db, page)
    page.title, page.content = new_title, new_content
    page.version += 1
    _sync_derived(db, page)
    causes.happened(db, "page_edited", page.id, page.title)
    db.commit()
    return page


def _maybe_snapshot(db: Session, page: Page) -> None:
    """Keep the state being replaced, at most once per interval of continuous editing."""
    last = db.scalar(
        select(func.max(PageRevision.created_at)).where(PageRevision.page_id == page.id)
    )
    if last is not None and utcnow() - last < REVISION_INTERVAL:
        return
    if last is None and not page.plain_text and not page.content:
        return
    snapshot(db, page, "autosave")


def snapshot(db: Session, page: Page, reason: str) -> PageRevision:
    revision = PageRevision(
        page_id=page.id,
        title=page.title,
        content=page.content,
        plain_text=page.plain_text,
        page_version=page.version,
        reason=reason,
    )
    db.add(revision)
    db.flush()
    stale = (
        select(PageRevision.id)
        .where(PageRevision.page_id == page.id)
        .order_by(PageRevision.created_at.desc())
        .offset(MAX_REVISIONS)
    )
    db.execute(delete(PageRevision).where(PageRevision.id.in_(stale)))
    return revision


def revisions(db: Session, page_id: str) -> list[PageRevision]:
    get(db, page_id)
    return list(
        db.scalars(
            select(PageRevision)
            .options(defer(PageRevision.content))
            .where(PageRevision.page_id == page_id)
            .order_by(PageRevision.created_at.desc())
        )
    )


def get_revision(db: Session, page_id: str, revision_id: str) -> PageRevision:
    revision = db.get(PageRevision, revision_id)
    if revision is None or revision.page_id != page_id:
        raise NotFound("This version doesn't exist.")
    return revision


def replace(
    db: Session, page: Page, content: list[Any], reason: str, title: str | None = None
) -> PageRevision:
    """Puts other content in a page and keeps what was there. The caller commits."""
    before = snapshot(db, page, reason)
    page.content = content
    page.title = page.title if title is None else title
    page.version += 1
    _sync_derived(db, page)
    db.flush()
    return before


def restore_revision(db: Session, page_id: str, revision_id: str) -> Page:
    page = get(db, page_id)
    revision = get_revision(db, page_id, revision_id)
    replace(db, page, revision.content, "before_restore", revision.title)
    db.commit()
    return page


def update_meta(db: Session, page_id: str, changes: dict[str, Any]) -> Page:
    page = get(db, page_id)
    cover = changes.get("cover_file_id")
    if cover and db.get(File, cover) is None:
        raise NotFound("The cover image doesn't exist.")
    for key in ("icon", "cover_file_id", "is_favorite"):
        if key in changes:
            setattr(page, key, changes[key])
    db.commit()
    return page


def mark_opened(db: Session, page_id: str) -> None:
    get(db, page_id)
    # Opening is not editing, so updated_at keeps its value.
    db.execute(
        update(Page)
        .where(Page.id == page_id)
        .values(last_opened_at=utcnow(), updated_at=Page.updated_at)
    )
    db.commit()


def move(db: Session, page_id: str, parent_id: str | None, index: int) -> Page:
    page = get(db, page_id)
    ancestor = parent_id
    while ancestor:
        if ancestor == page_id:
            raise Invalid("A page can't be moved inside itself.")
        ancestor = get(db, ancestor).parent_id
    page.parent_id = parent_id
    db.flush()
    siblings = [s for s in _siblings(db, parent_id) if s.id != page_id]
    siblings.insert(max(0, min(index, len(siblings))), page)
    for position, sibling in enumerate(siblings):
        if sibling.position != position or sibling is page:
            db.execute(
                update(Page)
                .where(Page.id == sibling.id)
                .values(position=position, updated_at=Page.updated_at)
            )
    db.commit()
    db.refresh(page)
    return page


def subtree(db: Session, root_id: str) -> list[Page]:
    found: list[Page] = []
    frontier = [root_id]
    while frontier:
        children = list(
            db.scalars(select(Page).where(Page.parent_id.in_(frontier)).order_by(Page.position))
        )
        found += children
        frontier = [c.id for c in children]
    return found


def duplicate(db: Session, page_id: str) -> Page:
    source = get(db, page_id)
    ids = {source.id: new_id()}
    originals = [source] + [p for p in subtree(db, page_id) if not p.deleted_at]
    copies = []
    for original in originals:
        ids.setdefault(original.id, new_id())
        is_root = original is source
        copy = Page(
            id=ids[original.id],
            parent_id=source.parent_id if is_root else ids[original.parent_id],
            title=f"{original.title or 'Untitled'} (copy)" if is_root else original.title,
            icon=original.icon,
            cover_file_id=original.cover_file_id,
            content=original.content,
            position=_next_position(db, source.parent_id) if is_root else original.position,
        )
        db.add(copy)
        db.flush()
        copies.append(copy)
    names = tags.for_entities(db, "page", list(ids))
    for original, copy in zip(originals, copies, strict=True):
        tags.set_tags(db, "page", copy.id, names[original.id])
        _sync_derived(db, copy)
    db.commit()
    return copies[0]


def trash(db: Session, page_id: str) -> None:
    page = get(db, page_id)
    now = utcnow()
    # Pages already in the trash keep their own root, so they restore separately.
    for item in [page] + [p for p in subtree(db, page_id) if not p.deleted_at]:
        item.deleted_at, item.deleted_root_id = now, page_id
        search.remove(db, "page", item.id)
    db.commit()


def trashed(db: Session) -> list[Page]:
    return list(
        db.scalars(
            select(Page)
            .options(defer(Page.content), defer(Page.plain_text))
            .where(Page.deleted_root_id == Page.id)
            .order_by(Page.deleted_at.desc())
        )
    )


def _get_trashed(db: Session, page_id: str) -> Page:
    page = db.get(Page, page_id)
    if page is None or page.deleted_root_id != page_id:
        raise NotFound("This page isn't in the trash.")
    return page


def restore(db: Session, page_id: str) -> Page:
    page = _get_trashed(db, page_id)
    parent = db.get(Page, page.parent_id) if page.parent_id else None
    if parent is not None and parent.deleted_at:
        page.parent_id = None
    page.position = _next_position(db, page.parent_id)
    for item in db.scalars(select(Page).where(Page.deleted_root_id == page_id)).all():
        item.deleted_at = item.deleted_root_id = None
        reindex(db, item)
    db.commit()
    return page


def delete_forever(db: Session, page_id: str) -> None:
    _get_trashed(db, page_id)
    # Children trashed on their own are independent items: keep them, at the top level.
    db.execute(
        update(Page)
        .where(
            Page.parent_id.in_(select(Page.id).where(Page.deleted_root_id == page_id)),
            Page.deleted_root_id != page_id,
        )
        .values(parent_id=None)
    )
    gone = select(Page.id).where(Page.deleted_root_id == page_id)
    db.execute(delete(EntityTag).where(EntityTag.kind == "page", EntityTag.entity_id.in_(gone)))
    db.execute(delete(Page).where(Page.deleted_root_id == page_id))
    db.commit()


def backlinks(db: Session, page_id: str) -> list[Page]:
    get(db, page_id)
    return list(
        db.scalars(
            select(Page)
            .options(defer(Page.content))
            .join(PageLink, PageLink.source_id == Page.id)
            .where(PageLink.target_id == page_id, Page.deleted_at.is_(None))
            .order_by(Page.updated_at.desc())
        )
    )

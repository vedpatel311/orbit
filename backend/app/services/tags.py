from collections import defaultdict

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.errors import Invalid
from app.models import EntityTag, Tag


def set_tags(db: Session, kind: str, entity_id: str, names: list[str]) -> None:
    """Make the entity's tags exactly these, creating new ones and dropping unused ones."""
    cleaned = {n.strip().lstrip("#").casefold(): n.strip().lstrip("#") for n in names}
    cleaned.pop("", None)
    if any(len(n) > 60 for n in cleaned.values()):
        raise Invalid("Tags can be at most 60 characters long.")
    db.execute(delete(EntityTag).where(EntityTag.kind == kind, EntityTag.entity_id == entity_id))
    existing = {t.name.casefold(): t for t in db.scalars(select(Tag))} if cleaned else {}
    for key, name in cleaned.items():
        tag = existing.get(key)
        if tag is None:
            tag = Tag(name=name)
            db.add(tag)
            db.flush()
        db.add(EntityTag(tag_id=tag.id, kind=kind, entity_id=entity_id))
    db.flush()
    db.execute(delete(Tag).where(Tag.id.not_in(select(EntityTag.tag_id))))


def for_entities(db: Session, kind: str, ids: list[str]) -> dict[str, list[str]]:
    found = defaultdict(list)
    rows = db.execute(
        select(EntityTag.entity_id, Tag.name)
        .join(Tag, Tag.id == EntityTag.tag_id)
        .where(EntityTag.kind == kind, EntityTag.entity_id.in_(ids))
        .order_by(Tag.name)
    )
    for entity_id, name in rows:
        found[entity_id].append(name)
    return found


def counts(db: Session) -> list[tuple[str, int]]:
    rows = db.execute(
        select(Tag.name, func.count()).join(EntityTag).group_by(Tag.id).order_by(Tag.name)
    )
    return [(name, count) for name, count in rows]

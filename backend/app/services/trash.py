"""Deleted tasks, projects, events, databases and canvases. Pages have a trash of their own."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models import (
    CalendarEvent,
    Canvas,
    CustomDatabase,
    DatabaseRecord,
    EntityTag,
    File,
    Project,
    Task,
)

MODELS = {
    "task": Task,
    "project": Project,
    "event": CalendarEvent,
    "database": CustomDatabase,
    "record": DatabaseRecord,
    "canvas": Canvas,
    "file": File,
}


def listing(db: Session) -> list[dict]:
    items = []
    for kind, model in MODELS.items():
        rows = db.scalars(select(model).where(model.deleted_at.is_not(None))).all()
        together = {(row.id, row.deleted_at) for row in rows}
        for row in rows:
            if kind == "task" and (row.parent_id, row.deleted_at) in together:
                continue  # Comes back with its parent.
            if kind == "record" and db.get(CustomDatabase, row.database_id).deleted_at:
                continue  # Can't come back before its database does.
            title = (
                row.name if kind in ("project", "database", "canvas") else row.title or "Untitled"
            )
            items.append({"kind": kind, "id": row.id, "title": title, "deleted_at": row.deleted_at})
    return sorted(items, key=lambda i: i["deleted_at"], reverse=True)


def delete_forever(db: Session, kind: str, entity_id: str) -> None:
    model = MODELS.get(kind)
    row = db.get(model, entity_id) if model else None
    if row is None or row.deleted_at is None:
        raise NotFound("This isn't in the trash.")
    gone = [entity_id]
    if kind == "task":
        gone += db.scalars(select(Task.id).where(Task.parent_id == entity_id))
    for item in db.scalars(
        select(EntityTag).where(EntityTag.kind == kind, EntityTag.entity_id.in_(gone))
    ):
        db.delete(item)
    db.delete(row)
    db.commit()

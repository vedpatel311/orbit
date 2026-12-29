"""Deleted tasks, projects and events. Pages keep their own trash, which has a hierarchy."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.models import CalendarEvent, EntityTag, Project, Task

MODELS = {"task": Task, "project": Project, "event": CalendarEvent}


def listing(db: Session) -> list[dict]:
    items = []
    for kind, model in MODELS.items():
        rows = db.scalars(select(model).where(model.deleted_at.is_not(None))).all()
        together = {(row.id, row.deleted_at) for row in rows}
        for row in rows:
            if kind == "task" and (row.parent_id, row.deleted_at) in together:
                continue  # Comes back with its parent.
            title = row.name if kind == "project" else row.title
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

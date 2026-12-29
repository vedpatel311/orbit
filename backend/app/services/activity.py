from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Activity


def record(
    db: Session, kind: str, entity_id: str, action: str, title: str, project_id: str | None = None
) -> None:
    db.add(
        Activity(kind=kind, entity_id=entity_id, action=action, title=title, project_id=project_id)
    )


def for_project(db: Session, project_id: str, limit: int = 50) -> list[Activity]:
    query = select(Activity).where(Activity.project_id == project_id)
    return list(db.scalars(query.order_by(Activity.created_at.desc()).limit(limit)))

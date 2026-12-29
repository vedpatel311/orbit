"""Projects and milestones. Progress always comes from real tasks and milestones."""

from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.db import new_id, utcnow
from app.core.errors import Invalid, NotFound
from app.models import Milestone, Page, Project, ProjectPage, Task
from app.services import activity, search

KIND = "project"
COLORS = ("violet", "blue", "teal", "amber", "rose", "green")


def get(db: Session, project_id: str) -> Project:
    project = db.get(Project, project_id)
    if project is None or project.deleted_at:
        raise NotFound("This project doesn't exist or was deleted.")
    return project


def _check(project: Project) -> None:
    if project.start_date and project.due_date and project.due_date < project.start_date:
        raise Invalid("The due date is before the start date.")


def _index(db: Session, project: Project) -> None:
    db.flush()
    body = f"{project.summary}\n{project.objectives}".strip()
    search.index(db, KIND, project.id, project.name, body)


def describe(db: Session, items: list[Project]) -> list[dict]:
    ids = [p.id for p in items]

    def counts(model, extra=()):
        rows = db.execute(
            select(model.project_id, func.count(), func.count(model.completed_at))
            .where(model.project_id.in_(ids), *extra)
            .group_by(model.project_id)
        )
        return {project: (total, done) for project, total, done in rows}

    # Subtasks are part of their parent's work, so only top-level tasks count.
    by_task = counts(Task, (Task.deleted_at.is_(None), Task.parent_id.is_(None)))
    by_milestone = counts(Milestone)
    result = []
    for project in items:
        tasks, finished = by_task.get(project.id, (0, 0))
        milestones, reached = by_milestone.get(project.id, (0, 0))
        total = tasks + milestones
        result.append(
            {
                **{c.key: getattr(project, c.key) for c in Project.__table__.columns},
                "task_total": tasks,
                "task_done": finished,
                "milestone_total": milestones,
                "milestone_done": reached,
                "progress": round((finished + reached) / total, 4) if total else None,
            }
        )
    return result


def listing(db: Session) -> list[dict]:
    query = select(Project).where(Project.deleted_at.is_(None))
    return describe(db, list(db.scalars(query.order_by(Project.position, Project.created_at))))


def detail(db: Session, project_id: str) -> dict:
    project = get(db, project_id)
    milestones = db.scalars(
        select(Milestone).where(Milestone.project_id == project_id).order_by(Milestone.position)
    ).all()
    linked = db.scalars(
        select(Page)
        .join(ProjectPage, ProjectPage.page_id == Page.id)
        .where(ProjectPage.project_id == project_id, Page.deleted_at.is_(None))
        .order_by(Page.title)
    ).all()
    return {**describe(db, [project])[0], "milestones": milestones, "pages": linked}


def create(db: Session, values: dict[str, Any]) -> Project:
    top = db.scalar(select(func.max(Project.position)))
    if not values.get("color"):
        # The least used colour, so projects stay easy to tell apart.
        used = dict(db.execute(select(Project.color, func.count()).group_by(Project.color)).all())
        values = {**values, "color": min(COLORS, key=lambda c: used.get(c, 0))}
    project = Project(id=new_id(), position=(top or 0) + 1, **values)
    _check(project)
    db.add(project)
    _index(db, project)
    activity.record(db, KIND, project.id, "created", project.name, project.id)
    db.commit()
    return project


def update(db: Session, project_id: str, changes: dict[str, Any]) -> Project:
    project = get(db, project_id)
    if "status" in changes and changes["status"] != project.status:
        activity.record(db, KIND, project.id, changes["status"], project.name, project.id)
    for key, value in changes.items():
        setattr(project, key, value)
    _check(project)
    _index(db, project)
    db.commit()
    return project


def remove(db: Session, project_id: str) -> None:
    """Tasks keep their link, so restoring the project brings its work back together."""
    project = get(db, project_id)
    project.deleted_at = utcnow()
    search.remove(db, KIND, project.id)
    db.commit()


def restore(db: Session, project_id: str) -> Project:
    project = db.get(Project, project_id)
    if project is None or not project.deleted_at:
        raise NotFound("This project isn't in the trash.")
    project.deleted_at = None
    _index(db, project)
    db.commit()
    return project


def set_pages(db: Session, project_id: str, page_ids: list[str]) -> None:
    get(db, project_id)
    db.execute(delete(ProjectPage).where(ProjectPage.project_id == project_id))
    for page_id in dict.fromkeys(page_ids):
        if db.get(Page, page_id) is None:
            raise NotFound("The linked page doesn't exist.")
        db.add(ProjectPage(project_id=project_id, page_id=page_id))
    db.commit()


def _milestone(db: Session, project_id: str, milestone_id: str) -> Milestone:
    milestone = db.get(Milestone, milestone_id)
    if milestone is None or milestone.project_id != project_id:
        raise NotFound("This milestone doesn't exist.")
    return milestone


def add_milestone(db: Session, project_id: str, values: dict[str, Any]) -> Milestone:
    get(db, project_id)
    top = db.scalar(select(func.max(Milestone.position)).where(Milestone.project_id == project_id))
    milestone = Milestone(project_id=project_id, position=(top or 0) + 1, **values)
    db.add(milestone)
    db.commit()
    return milestone


def update_milestone(
    db: Session, project_id: str, milestone_id: str, changes: dict[str, Any]
) -> Milestone:
    milestone = _milestone(db, project_id, milestone_id)
    done = changes.pop("completed", None)
    if done is not None and done != bool(milestone.completed_at):
        milestone.completed_at = utcnow() if done else None
        action = "completed" if done else "reopened"
        activity.record(db, "milestone", milestone.id, action, milestone.title, project_id)
    for key, value in changes.items():
        setattr(milestone, key, value)
    db.commit()
    return milestone


def delete_milestone(db: Session, project_id: str, milestone_id: str) -> None:
    db.delete(_milestone(db, project_id, milestone_id))
    db.commit()

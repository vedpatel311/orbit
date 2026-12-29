"""Tasks: ordering, recurrence, dependencies, completion history."""

from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from sqlalchemy import delete, func, or_, select, true
from sqlalchemy.orm import Session

from app.core.db import new_id, utcnow
from app.core.errors import Invalid, NotFound
from app.models import (
    Milestone,
    Page,
    Project,
    Task,
    TaskCompletion,
    TaskDependency,
    TaskPage,
)
from app.services import activity, causes, recurrence, search, tags

KIND = "task"
RECENT = timedelta(days=7)
SIMPLE_FIELDS = {
    "title",
    "description",
    "priority",
    "start_date",
    "due_date",
    "estimate_minutes",
    "project_id",
    "milestone_id",
}


def get(db: Session, task_id: str) -> Task:
    task = db.get(Task, task_id)
    if task is None or task.deleted_at:
        raise NotFound("This task doesn't exist or was deleted.")
    return task


def listing(
    db: Session,
    scope: str = "active",
    project_id: str | None = None,
    parent_id: str | None = None,
    limit: int = 1000,
    offset: int = 0,
) -> list[dict]:
    """`active` is everything open plus what was finished in the last week."""
    query = select(Task).where(Task.deleted_at.is_(None))
    if project_id:
        query = query.where(Task.project_id == project_id)
    if parent_id:
        query = query.where(Task.parent_id == parent_id)
    if scope == "active":
        query = query.where(
            or_(Task.completed_at.is_(None), Task.completed_at > utcnow() - RECENT)
        ).order_by(Task.position)
    elif scope == "done":
        query = query.where(Task.completed_at.is_not(None)).order_by(Task.completed_at.desc())
    else:
        query = query.order_by(Task.position)
    return describe(db, list(db.scalars(query.limit(limit).offset(offset))))


def _among(column, ids: list[str]):
    """Limits a query to these tasks. For very many, reading all rows is faster than comparing."""
    return column.in_(ids) if len(ids) <= 500 else true()


def describe(db: Session, items: list[Task]) -> list[dict]:
    """Task fields plus tags, subtask counts, dependencies and links, in a few queries."""
    ids = [t.id for t in items]
    names = tags.for_entities(db, KIND, ids)
    subtasks: dict[str, tuple[int, int]] = {
        parent: (total, done)
        for parent, total, done in db.execute(
            select(Task.parent_id, func.count(), func.count(Task.completed_at))
            .where(_among(Task.parent_id, ids), Task.deleted_at.is_(None))
            .group_by(Task.parent_id)
        )
    }
    needs: dict[str, list[str]] = defaultdict(list)
    blocked = set()
    for task_id, other, finished in db.execute(
        select(TaskDependency.task_id, Task.id, Task.completed_at)
        .join(Task, Task.id == TaskDependency.depends_on_id)
        .where(_among(TaskDependency.task_id, ids), Task.deleted_at.is_(None))
    ):
        needs[task_id].append(other)
        if finished is None:
            blocked.add(task_id)
    linked: dict[str, list[str]] = defaultdict(list)
    for task_id, page_id in db.execute(
        select(TaskPage.task_id, TaskPage.page_id)
        .join(Page, Page.id == TaskPage.page_id)
        .where(_among(TaskPage.task_id, ids), Page.deleted_at.is_(None))
    ):
        linked[task_id].append(page_id)
    return [
        {
            **{c.key: getattr(t, c.key) for c in Task.__table__.columns},
            "tags": names[t.id],
            "subtask_total": subtasks.get(t.id, (0, 0))[0],
            "subtask_done": subtasks.get(t.id, (0, 0))[1],
            "depends_on": needs[t.id],
            "blocked": t.id in blocked,
            "page_ids": linked[t.id],
        }
        for t in items
    ]


def _check_references(db: Session, values: dict[str, Any]) -> None:
    project = values.get("project_id")
    if project:
        found = db.get(Project, project)
        if found is None or found.deleted_at:
            raise NotFound("This project doesn't exist.")
    milestone = values.get("milestone_id")
    if milestone:
        found = db.get(Milestone, milestone)
        if found is None or found.project_id != project:
            raise Invalid("This milestone belongs to another project.")


def _index(db: Session, task: Task) -> None:
    db.flush()
    names = " ".join(f"#{n}" for n in tags.for_entities(db, KIND, [task.id])[task.id])
    search.index(db, KIND, task.id, task.title, f"{task.description}\n{names}".strip())


def _end_of_column(db: Session, status: str) -> float:
    top = db.scalar(select(func.max(Task.position)).where(Task.status == status))
    return (top or 0.0) + 1.0


def create(db: Session, values: dict[str, Any], commit: bool = True) -> Task:
    values = dict(values)
    names, needs = values.pop("tags", []), values.pop("depends_on", [])
    page_ids, status = values.pop("page_ids", []), values.pop("status", "todo")
    values["recurrence"] = recurrence.normalise(values.get("recurrence"))
    if parent_id := values.get("parent_id"):
        parent = get(db, parent_id)
        if parent.parent_id:
            raise Invalid("Subtasks can't have subtasks of their own.")
        values["project_id"] = parent.project_id
        values["milestone_id"] = parent.milestone_id
    _check_references(db, values)
    task = Task(id=new_id(), position=_end_of_column(db, "todo"), **values)
    db.add(task)
    db.flush()
    tags.set_tags(db, KIND, task.id, names)
    _set_dependencies(db, task, needs)
    _set_pages(db, task, page_ids)
    _index(db, task)
    activity.record(db, KIND, task.id, "created", task.title, task.project_id)
    causes.happened(db, "task_created", task.id, task.title)
    if status != "todo":
        _set_status(db, task, status)
    if commit:
        db.commit()
    return task


def create_many(db: Session, items: list[dict[str, Any]]) -> list[Task]:
    """All of them or none."""
    made = [create(db, values, commit=False) for values in items]
    db.commit()
    return made


def update(db: Session, task_id: str, changes: dict[str, Any]) -> Task:
    task = get(db, task_id)
    if "project_id" in changes and changes["project_id"] != task.project_id:
        changes.setdefault("milestone_id", None)
    _check_references(
        db,
        {
            "project_id": changes.get("project_id", task.project_id),
            "milestone_id": changes.get("milestone_id", task.milestone_id),
        },
    )
    for key in SIMPLE_FIELDS & changes.keys():
        setattr(task, key, changes[key])
    if {"project_id", "milestone_id"} & changes.keys():
        for child in db.scalars(select(Task).where(Task.parent_id == task.id)):
            child.project_id, child.milestone_id = task.project_id, task.milestone_id
    if "recurrence" in changes:
        task.recurrence = recurrence.normalise(changes["recurrence"])
    if "tags" in changes:
        tags.set_tags(db, KIND, task.id, changes["tags"])
    if "depends_on" in changes:
        _set_dependencies(db, task, changes["depends_on"])
    if "page_ids" in changes:
        _set_pages(db, task, changes["page_ids"])
    if "status" in changes:
        _set_status(db, task, changes["status"])
    _index(db, task)
    db.commit()
    return task


def _set_pages(db: Session, task: Task, page_ids: list[str]) -> None:
    db.execute(delete(TaskPage).where(TaskPage.task_id == task.id))
    for page_id in dict.fromkeys(page_ids):
        if db.get(Page, page_id) is None:
            raise NotFound("The linked page doesn't exist.")
        db.add(TaskPage(task_id=task.id, page_id=page_id))


def _set_dependencies(db: Session, task: Task, needs: list[str]) -> None:
    db.execute(delete(TaskDependency).where(TaskDependency.task_id == task.id))
    edges = defaultdict(set)
    for source, target in db.execute(select(TaskDependency.task_id, TaskDependency.depends_on_id)):
        edges[source].add(target)
    for other in dict.fromkeys(needs):
        get(db, other)
        seen, stack = set(), [other]
        while stack:
            current = stack.pop()
            if current == task.id:
                raise Invalid("These tasks would end up waiting for each other.")
            if current not in seen:
                seen.add(current)
                stack += edges[current]
        db.add(TaskDependency(task_id=task.id, depends_on_id=other))


def _set_status(db: Session, task: Task, status: str) -> None:
    if status == task.status:
        return
    if status != "done":
        if task.status == "done":
            _forget_last_completion(db, task)
        task.status, task.completed_at = status, None
        task.position = _end_of_column(db, status)
        return
    done = TaskCompletion(task_id=task.id, due_date=task.due_date, start_date=task.start_date)
    db.add(done)
    activity.record(db, KIND, task.id, "completed", task.title, task.project_id)
    causes.happened(db, "task_completed", task.id, task.title)
    if task.recurrence and _roll_forward(db, task):
        return
    task.status, task.completed_at = "done", utcnow()
    task.position = _end_of_column(db, "done")


def _roll_forward(db: Session, task: Task) -> bool:
    """Move a repeating task to its next date instead of closing it."""
    today = date.today()
    current = task.due_date or today
    upcoming = recurrence.next_date(task.recurrence, current, today)
    rule = recurrence.advance(task.recurrence)
    if upcoming is None or rule is None:
        return False
    if task.start_date:
        task.start_date += upcoming - current
    task.due_date, task.recurrence, task.status = upcoming, rule, "todo"
    for child in db.scalars(select(Task).where(Task.parent_id == task.id)):
        child.status, child.completed_at = "todo", None
    return True


def _forget_last_completion(db: Session, task: Task) -> TaskCompletion | None:
    last = db.scalar(
        select(TaskCompletion)
        .where(TaskCompletion.task_id == task.id)
        .order_by(TaskCompletion.completed_at.desc())
        .limit(1)
    )
    if last:
        db.delete(last)
    return last


def undo_completion(db: Session, task_id: str) -> Task:
    """Take back the latest completion, including the date a repeating task moved on from."""
    task = get(db, task_id)
    last = _forget_last_completion(db, task)
    if last is None:
        raise Invalid("This task hasn't been completed.")
    if task.recurrence:
        if "COUNT=" in task.recurrence and task.status != "done":
            parts = dict(p.split("=", 1) for p in task.recurrence.split(";"))
            parts["COUNT"] = str(int(parts["COUNT"]) + 1)
            task.recurrence = ";".join(f"{k}={v}" for k, v in parts.items())
        task.due_date, task.start_date = last.due_date, last.start_date
    task.status, task.completed_at = "todo", None
    db.commit()
    return task


def completions(db: Session, task_id: str) -> list[TaskCompletion]:
    get(db, task_id)
    return list(
        db.scalars(
            select(TaskCompletion)
            .where(TaskCompletion.task_id == task_id)
            .order_by(TaskCompletion.completed_at.desc())
        )
    )


def move(db: Session, task_id: str, status: str, before_id: str | None) -> Task:
    """Place a task in a column, just above another task or at the end."""
    task = get(db, task_id)
    _set_status(db, task, status)
    if task.status != status:  # A repeating task went back to the start on its own.
        db.commit()
        return task
    db.flush()
    others = list(
        db.scalars(
            select(Task)
            .where(Task.status == status, Task.id != task.id, Task.deleted_at.is_(None))
            .order_by(Task.position)
        )
    )
    at = next((i for i, t in enumerate(others) if t.id == before_id), len(others))
    low = others[at - 1].position if at > 0 else (others[0].position - 2 if others else 0)
    high = others[at].position if at < len(others) else low + 2
    task.position = (low + high) / 2
    if high - low < 1e-6:
        for index, item in enumerate([*others[:at], task, *others[at:]]):
            item.position = float(index)
    db.commit()
    return task


def remove(db: Session, task_id: str) -> None:
    task = get(db, task_id)
    now = utcnow()
    children = db.scalars(select(Task).where(Task.parent_id == task_id, Task.deleted_at.is_(None)))
    for item in [task, *children]:
        item.deleted_at = now
        search.remove(db, KIND, item.id)
    db.commit()


def restore(db: Session, task_id: str) -> Task:
    task = db.get(Task, task_id)
    if task is None or not task.deleted_at:
        raise NotFound("This task isn't in the trash.")
    together = db.scalars(
        select(Task).where(Task.parent_id == task_id, Task.deleted_at == task.deleted_at)
    ).all()
    parent = db.get(Task, task.parent_id) if task.parent_id else None
    if parent and parent.deleted_at:
        task.parent_id = None
    for item in [task, *together]:
        item.deleted_at = None
        _index(db, item)
    db.commit()
    return task

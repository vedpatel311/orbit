"""Tasks, projects, calendar and their trash."""

from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Query, Response, UploadFile
from pydantic import AwareDatetime

from app.api.deps import Ai, Conf, Db
from app.core.errors import TooLarge
from app.schemas.work import (
    ActivityOut,
    CompletionOut,
    EventCreate,
    EventOut,
    EventUpdate,
    FreeTime,
    ImportResult,
    MilestoneCreate,
    MilestoneOut,
    MilestoneUpdate,
    NextTask,
    OccurrenceOut,
    PageIds,
    ParsedTask,
    ProjectCreate,
    ProjectDetail,
    ProjectOut,
    ProjectUpdate,
    QuickText,
    StepIdea,
    TagCount,
    TaskBatch,
    TaskCreate,
    TaskIdea,
    TaskMove,
    TaskOut,
    TaskUpdate,
    TrashItem,
    TrashKind,
)
from app.services import (
    activity,
    canvases,
    databases,
    events,
    files,
    planning,
    projects,
    quickadd,
    tags,
    task_ideas,
    tasks,
    trash,
)

tasks_api = APIRouter(prefix="/tasks", tags=["tasks"])
projects_api = APIRouter(prefix="/projects", tags=["projects"])
calendar_api = APIRouter(prefix="/calendar", tags=["calendar"])
other_api = APIRouter()
MAX_ICS = 10 * 1024 * 1024


def one(db, task) -> dict:
    return tasks.describe(db, [task])[0]


@tasks_api.get("", response_model=list[TaskOut])
def list_tasks(
    db: Db,
    scope: Literal["active", "done", "all"] = "active",
    project_id: str | None = None,
    parent_id: str | None = None,
    limit: int = Query(1000, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    return tasks.listing(db, scope, project_id, parent_id, limit, offset)


@tasks_api.post("", response_model=TaskOut, status_code=201)
def create_task(body: TaskCreate, db: Db):
    return one(db, tasks.create(db, body.model_dump()))


@tasks_api.post("/parse", response_model=ParsedTask)
def parse_task(body: QuickText):
    return quickadd.parse(body.text, date.today())


@tasks_api.post("/batch", response_model=list[TaskOut], status_code=201)
def create_tasks(body: TaskBatch, db: Db):
    made = tasks.create_many(db, [t.model_dump() for t in body.tasks])
    return tasks.describe(db, made)


@tasks_api.get("/next", response_model=list[NextTask])
def next_tasks(db: Db):
    return planning.next_up(db, date.today())


@tasks_api.post("/ideas/page/{page_id}", response_model=list[TaskIdea])
def tasks_in_page(page_id: str, ai: Ai):
    return task_ideas.from_page(ai, page_id)


@tasks_api.post("/{task_id}/ideas/steps", response_model=list[StepIdea])
def steps_of_task(task_id: str, ai: Ai):
    return task_ideas.steps(ai, task_id)


@tasks_api.get("/{task_id}/free-times", response_model=list[FreeTime])
def free_times(task_id: str, db: Db):
    return planning.free_times(db, tasks.get(db, task_id), datetime.now().astimezone())


@tasks_api.get("/{task_id}", response_model=TaskOut)
def get_task(task_id: str, db: Db):
    return one(db, tasks.get(db, task_id))


@tasks_api.patch("/{task_id}", response_model=TaskOut)
def update_task(task_id: str, body: TaskUpdate, db: Db):
    return one(db, tasks.update(db, task_id, body.model_dump(exclude_unset=True)))


@tasks_api.post("/{task_id}/move", response_model=TaskOut)
def move_task(task_id: str, body: TaskMove, db: Db):
    return one(db, tasks.move(db, task_id, body.status, body.before_id))


@tasks_api.post("/{task_id}/undo-completion", response_model=TaskOut)
def undo_completion(task_id: str, db: Db):
    return one(db, tasks.undo_completion(db, task_id))


@tasks_api.get("/{task_id}/completions", response_model=list[CompletionOut])
def task_completions(task_id: str, db: Db):
    return tasks.completions(db, task_id)


@tasks_api.delete("/{task_id}", status_code=204)
def delete_task(task_id: str, db: Db):
    tasks.remove(db, task_id)


@projects_api.get("", response_model=list[ProjectOut])
def list_projects(db: Db):
    return projects.listing(db)


@projects_api.post("", response_model=ProjectDetail, status_code=201)
def create_project(body: ProjectCreate, db: Db):
    return projects.detail(db, projects.create(db, body.model_dump()).id)


@projects_api.get("/{project_id}", response_model=ProjectDetail)
def get_project(project_id: str, db: Db):
    return projects.detail(db, project_id)


@projects_api.patch("/{project_id}", response_model=ProjectDetail)
def update_project(project_id: str, body: ProjectUpdate, db: Db):
    projects.update(db, project_id, body.model_dump(exclude_unset=True))
    return projects.detail(db, project_id)


@projects_api.delete("/{project_id}", status_code=204)
def delete_project(project_id: str, db: Db):
    projects.remove(db, project_id)


@projects_api.put("/{project_id}/pages", response_model=ProjectDetail)
def set_project_pages(project_id: str, body: PageIds, db: Db):
    projects.set_pages(db, project_id, body.page_ids)
    return projects.detail(db, project_id)


@projects_api.get("/{project_id}/activity", response_model=list[ActivityOut])
def project_activity(project_id: str, db: Db):
    projects.get(db, project_id)
    return activity.for_project(db, project_id)


@projects_api.post("/{project_id}/milestones", response_model=MilestoneOut, status_code=201)
def add_milestone(project_id: str, body: MilestoneCreate, db: Db):
    return projects.add_milestone(db, project_id, body.model_dump())


@projects_api.patch("/{project_id}/milestones/{milestone_id}", response_model=MilestoneOut)
def update_milestone(project_id: str, milestone_id: str, body: MilestoneUpdate, db: Db):
    changes = body.model_dump(exclude_unset=True)
    return projects.update_milestone(db, project_id, milestone_id, changes)


@projects_api.delete("/{project_id}/milestones/{milestone_id}", status_code=204)
def delete_milestone(project_id: str, milestone_id: str, db: Db):
    projects.delete_milestone(db, project_id, milestone_id)


@calendar_api.get("/events", response_model=list[OccurrenceOut])
def list_events(db: Db, start: AwareDatetime, end: AwareDatetime, first: date, last: date):
    """`start`/`end` bound timed events; `first`/`last` are the same window as local dates."""
    return events.occurrences(db, start, end, first, last)


@calendar_api.post("/events", response_model=EventOut, status_code=201)
def create_event(body: EventCreate, db: Db):
    return events.create(db, body.model_dump())


@calendar_api.get("/events/{event_id}", response_model=EventOut)
def get_event(event_id: str, db: Db):
    return events.get(db, event_id)


@calendar_api.patch("/events/{event_id}", response_model=EventOut)
def update_event(event_id: str, body: EventUpdate, db: Db, occurrence: str | None = None):
    return events.update(db, event_id, body.model_dump(exclude_unset=True), occurrence)


@calendar_api.delete("/events/{event_id}", status_code=204)
def delete_event(event_id: str, db: Db, occurrence: str | None = None):
    events.remove(db, event_id, occurrence)


@calendar_api.post("/events/{event_id}/restore", response_model=EventOut)
def restore_event(event_id: str, db: Db, occurrence: str | None = None):
    return events.restore(db, event_id, occurrence)


@calendar_api.get("/export.ics", response_class=Response)
def export_calendar(db: Db):
    headers = {"Content-Disposition": 'attachment; filename="orbit.ics"'}
    return Response(events.export_ics(db), media_type="text/calendar", headers=headers)


@calendar_api.post("/import", response_model=ImportResult)
def import_calendar(file: UploadFile, db: Db):
    data = file.file.read(MAX_ICS + 1)
    if len(data) > MAX_ICS:
        raise TooLarge("Calendar files can be at most 10 MB.")
    return events.import_ics(db, data)


@other_api.get("/tags", response_model=list[TagCount], tags=["tags"])
def list_tags(db: Db):
    return [TagCount(name=name, count=count) for name, count in tags.counts(db)]


@other_api.get("/trash", response_model=list[TrashItem], tags=["trash"])
def list_trash(db: Db):
    return trash.listing(db)


@other_api.post("/trash/{kind}/{entity_id}/restore", status_code=204, tags=["trash"])
def restore_item(kind: TrashKind, entity_id: str, db: Db):
    restore = {
        "task": tasks.restore,
        "project": projects.restore,
        "event": events.restore,
        "database": databases.restore,
        "record": databases.restore_record,
        "canvas": canvases.restore,
        "file": files.restore,
    }
    restore[kind](db, entity_id)


@other_api.delete("/trash/{kind}/{entity_id}", status_code=204, tags=["trash"])
def delete_item(kind: TrashKind, entity_id: str, db: Db, config: Conf):
    if kind == "file":
        return files.delete_forever(db, config, entity_id)
    trash.delete_forever(db, kind, entity_id)

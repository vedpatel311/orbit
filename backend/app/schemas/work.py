from datetime import date, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field, field_validator

from app.schemas.core import Backlink, In, Out

TaskStatus = Literal["todo", "in_progress", "done"]
ProjectStatus = Literal["planned", "active", "paused", "completed"]
ProjectColor = Literal["violet", "blue", "teal", "green", "amber", "rose"]
Title = Field(min_length=1, max_length=500)


class Titled(In):
    @field_validator("title", "name", mode="before", check_fields=False)
    @classmethod
    def strip(cls, value):
        return value.strip() if isinstance(value, str) else value


class TaskCreate(Titled):
    title: str = Title
    description: str = Field(default="", max_length=50_000)
    status: TaskStatus = "todo"
    priority: int = Field(default=0, ge=0, le=3)
    start_date: date | None = None
    due_date: date | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=60_000)
    recurrence: str | None = Field(default=None, max_length=200)
    project_id: str | None = None
    milestone_id: str | None = None
    parent_id: str | None = None
    tags: list[str] = Field(default=[], max_length=30)
    depends_on: list[str] = Field(default=[], max_length=50)
    page_ids: list[str] = Field(default=[], max_length=50)


class TaskBatch(In):
    tasks: list[TaskCreate] = Field(min_length=1, max_length=50)


class TaskIdea(Out):
    title: str
    # The words in the page it comes from.
    quote: str
    due_date: date | None
    same_as: dict[str, str] | None


class StepIdea(Out):
    title: str
    estimate_minutes: int | None


class FreeTime(Out):
    starts_at: datetime
    ends_at: datetime


class TaskUpdate(Titled):
    """Fields left out stay as they are. Defaults are never applied."""

    title: str = Field(default="", min_length=1, max_length=500)
    description: str = Field(default="", max_length=50_000)
    status: TaskStatus = "todo"
    priority: int = Field(default=0, ge=0, le=3)
    start_date: date | None = None
    due_date: date | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=60_000)
    recurrence: str | None = Field(default=None, max_length=200)
    project_id: str | None = None
    milestone_id: str | None = None
    tags: list[str] = Field(default=[], max_length=30)
    depends_on: list[str] = Field(default=[], max_length=50)
    page_ids: list[str] = Field(default=[], max_length=50)


class TaskOut(Out):
    id: str
    title: str
    description: str
    status: TaskStatus
    priority: int
    start_date: date | None
    due_date: date | None
    estimate_minutes: int | None
    recurrence: str | None
    position: float
    project_id: str | None
    milestone_id: str | None
    parent_id: str | None
    completed_at: AwareDatetime | None
    created_at: AwareDatetime
    updated_at: AwareDatetime
    tags: list[str]
    subtask_total: int
    subtask_done: int
    depends_on: list[str]
    blocked: bool
    page_ids: list[str]


class TaskMove(In):
    status: TaskStatus
    before_id: str | None = None


class CompletionOut(Out):
    id: str
    due_date: date | None
    completed_at: AwareDatetime


class QuickText(In):
    text: str = Field(max_length=1000)


class ParsedTask(Out):
    title: str
    due_date: date | None
    priority: int
    tags: list[str]
    recurrence: str | None


class TagCount(BaseModel):
    name: str
    count: int


class ProjectCreate(Titled):
    name: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=5000)
    objectives: str = Field(default="", max_length=20_000)
    status: ProjectStatus = "active"
    color: ProjectColor | None = None
    start_date: date | None = None
    due_date: date | None = None


class ProjectUpdate(Titled):
    name: str = Field(default="", min_length=1, max_length=200)
    summary: str = Field(default="", max_length=5000)
    objectives: str = Field(default="", max_length=20_000)
    status: ProjectStatus = "active"
    color: ProjectColor = "violet"
    start_date: date | None = None
    due_date: date | None = None


class ProjectOut(Out):
    id: str
    name: str
    summary: str
    objectives: str
    status: ProjectStatus
    color: ProjectColor
    start_date: date | None
    due_date: date | None
    created_at: AwareDatetime
    updated_at: AwareDatetime
    task_total: int
    task_done: int
    milestone_total: int
    milestone_done: int
    progress: float | None


class MilestoneCreate(Titled):
    title: str = Field(min_length=1, max_length=300)
    due_date: date | None = None


class MilestoneUpdate(Titled):
    title: str = Field(default="", min_length=1, max_length=300)
    due_date: date | None = None
    completed: bool = False


class MilestoneOut(Out):
    id: str
    title: str
    due_date: date | None
    completed_at: AwareDatetime | None


class ProjectDetail(ProjectOut):
    milestones: list[MilestoneOut]
    pages: list[Backlink]


class PageIds(In):
    page_ids: list[str] = Field(max_length=500)


class ActivityOut(Out):
    id: str
    kind: str
    entity_id: str
    action: str
    title: str
    created_at: AwareDatetime


class EventCreate(Titled):
    title: str = Field(min_length=1, max_length=300)
    description: str = Field(default="", max_length=20_000)
    location: str = Field(default="", max_length=300)
    all_day: bool = False
    start_date: date | None = None
    end_date: date | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    timezone: str | None = Field(default=None, max_length=64)
    recurrence: str | None = Field(default=None, max_length=200)
    task_id: str | None = None


class EventUpdate(Titled):
    title: str = Field(default="", min_length=1, max_length=300)
    description: str = Field(default="", max_length=20_000)
    location: str = Field(default="", max_length=300)
    all_day: bool = False
    start_date: date | None = None
    end_date: date | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    timezone: str = Field(default="UTC", max_length=64)
    recurrence: str | None = Field(default=None, max_length=200)
    task_id: str | None = None


class EventOut(Out):
    id: str
    title: str
    description: str
    location: str
    all_day: bool
    start_date: date | None
    end_date: date | None
    starts_at: AwareDatetime | None
    ends_at: AwareDatetime | None
    timezone: str
    recurrence: str | None
    task_id: str | None


class OccurrenceOut(EventOut):
    occurrence: str


class ImportResult(BaseModel):
    added: int
    updated: int
    skipped: int


TrashKind = Literal["task", "project", "event", "database", "record", "canvas", "file"]


class TrashItem(BaseModel):
    kind: TrashKind
    id: str
    title: str
    deleted_at: AwareDatetime


class NextTask(Out):
    task: TaskOut
    reasons: list[str]

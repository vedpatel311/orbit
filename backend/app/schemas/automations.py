from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import Field

from app.schemas.core import In, Out

Clock = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class ScheduleTrigger(In):
    kind: Literal["schedule"]
    # None is once, on the day in "from".
    repeat: str | None = Field(default=None, max_length=200)
    time: Clock
    start: date | None = Field(default=None, alias="from")


class EventTrigger(In):
    kind: Literal[
        "page_edited",
        "task_created",
        "task_completed",
        "inbox_added",
        "file_added",
        "record_added",
    ]


Trigger = Annotated[ScheduleTrigger | EventTrigger, Field(discriminator="kind")]


class Condition(In):
    field: Literal["text", "tag", "project", "database"]
    value: str = Field(min_length=1, max_length=200)


class AgentAction(In):
    kind: Literal["agent"]
    agent_id: str
    task: str = Field(default="", max_length=4000)


class TaskAction(In):
    kind: Literal["task"]
    title: str = Field(max_length=500)
    due_in_days: int | None = Field(default=None, ge=0, le=365)
    project_id: str | None = None


class PageAction(In):
    kind: Literal["page"]
    title: str = Field(max_length=500)
    text: str = Field(default="", max_length=20_000)


class BackupAction(In):
    kind: Literal["backup"]


Action = Annotated[
    AgentAction | TaskAction | PageAction | BackupAction, Field(discriminator="kind")
]


class AutomationIn(In):
    name: str = Field(min_length=1, max_length=200)
    enabled: bool = False
    trigger: Trigger
    conditions: list[Condition] = Field(default=[], max_length=5)
    actions: list[Action] = Field(min_length=1, max_length=5)
    missed: Literal["run", "skip"] = "run"


class AutomationPatch(In):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    enabled: bool | None = None
    trigger: Trigger | None = None
    conditions: list[Condition] | None = Field(default=None, max_length=5)
    actions: list[Action] | None = Field(default=None, min_length=1, max_length=5)
    missed: Literal["run", "skip"] | None = None


class AutomationOut(Out):
    id: str
    name: str
    enabled: bool
    trigger: dict[str, Any]
    conditions: list[dict[str, Any]]
    actions: list[dict[str, Any]]
    missed: Literal["run", "skip"]
    next_run_at: datetime | None
    problem: str | None


class AutomationRunOut(Out):
    id: str
    automation_id: str
    reason: str
    kind: str | None
    entity_id: str | None
    status: Literal["waiting", "running", "done", "failed", "skipped", "cancelled"]
    due_at: datetime
    attempts: int
    steps: list[dict[str, Any]]
    problem: str | None
    created_at: datetime
    ended_at: datetime | None


class Wish(In):
    text: str = Field(min_length=3, max_length=1000)


class Draft(Out):
    """What Orbit understood. Nothing is stored."""

    automation: dict[str, Any]
    # What it couldn't work out, for the user to look at.
    unsure: list[str]

from datetime import datetime

from pydantic import Field

from app.schemas.automations import Clock
from app.schemas.core import In, Out


class LivingIn(In):
    agent_id: str
    task: str = Field(default="", max_length=4000)
    repeat: str | None = Field(default=None, max_length=200)
    time: Clock = "08:00"
    paused: bool = False


class LivingOut(Out):
    agent_id: str
    agent: str
    task: str
    repeat: str | None
    time: str
    paused: bool
    next_run_at: datetime | None
    refreshing: bool
    refreshed_at: datetime | None
    problem: str | None
    can_undo: bool
    shown_run_id: str | None
    sources: int
    # So that an open page notices that its text has changed.
    page_version: int

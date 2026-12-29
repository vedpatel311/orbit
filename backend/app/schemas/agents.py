from datetime import date, datetime
from typing import Any, Literal

from pydantic import Field

from app.schemas.core import In, Out


class AgentIn(In):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    instructions: str = Field(min_length=1, max_length=8000)
    tools: list[str] = Field(default=[], max_length=20)
    begin_with: list[str] = Field(default=[], max_length=20)
    model: str | None = Field(default=None, max_length=200)
    max_steps: int = Field(default=6, ge=1, le=15)
    timeout_seconds: int = Field(default=300, ge=30, le=1800)
    output: Literal["answer", "page"] = "answer"
    suggest_tasks: bool = False


class AgentPatch(In):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=300)
    instructions: str | None = Field(default=None, min_length=1, max_length=8000)
    tools: list[str] | None = Field(default=None, max_length=20)
    begin_with: list[str] | None = Field(default=None, max_length=20)
    model: str | None = Field(default=None, max_length=200)
    max_steps: int | None = Field(default=None, ge=1, le=15)
    timeout_seconds: int | None = Field(default=None, ge=30, le=1800)
    output: Literal["answer", "page"] | None = None
    suggest_tasks: bool | None = None


class AgentOut(Out):
    id: str
    name: str
    description: str
    instructions: str
    tools: list[str]
    begin_with: list[str]
    model: str | None
    max_steps: int
    timeout_seconds: int
    output: Literal["answer", "page"]
    suggest_tasks: bool


class ToolOut(Out):
    name: str
    label: str
    internet: bool


class RunIn(In):
    task: str = Field(default="", max_length=4000)
    page_id: str | None = None


class RunOut(Out):
    id: str
    agent_id: str
    task: str
    page_id: str | None
    status: Literal["waiting", "running", "done", "failed", "cancelled"]
    steps: list[dict[str, Any]]
    sources: list[dict[str, Any]]
    result: str
    ideas: list[dict[str, Any]]
    result_page_id: str | None
    problem: str | None
    model: str | None
    created_at: datetime
    started_at: datetime | None
    ended_at: datetime | None


class Decision(In):
    accept: bool
    title: str | None = Field(default=None, min_length=1, max_length=500)
    due_date: date | None = None

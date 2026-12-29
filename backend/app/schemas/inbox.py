from datetime import date, datetime
from typing import Any, Literal

from pydantic import Field

from app.schemas.core import In, Out


class InboxText(In):
    text: str = Field(min_length=1, max_length=200_000)


class InboxTask(In):
    title: str = Field(min_length=1, max_length=500)
    due_date: date | None = None


class InboxChoice(In):
    """What the user accepted, after any changes they made to the suggestion."""

    kind: Literal["page", "task", "tasks"]
    title: str = Field(default="", max_length=500)
    summary: str = Field(default="", max_length=20_000)
    project_id: str | None = None
    due_date: date | None = None
    tags: list[str] = Field(default=[], max_length=30)
    tasks: list[InboxTask] = Field(default=[], max_length=50)


class InboxOut(Out):
    id: str
    kind: Literal["text", "link", "file"]
    original: str
    title: str
    text: str
    text_length: int
    status: Literal["waiting", "ready", "filed", "archived"]
    suggestion: dict[str, Any] | None
    problem: str | None
    filed_as: list[dict[str, str]]
    file: dict[str, Any] | None
    created_at: datetime

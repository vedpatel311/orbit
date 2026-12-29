from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.ai.provider import ModelInfo
from app.ai.settings import AiSettings
from app.schemas.core import In, Out


class AiSettingsPatch(In):
    enabled: bool | None = None
    provider: Literal["ollama", "openai"] | None = None
    base_url: str | None = None
    model: str | None = Field(default=None, min_length=1)
    context_tokens: int | None = None
    max_tokens: int | None = None
    temperature: float | None = None
    timeout_seconds: int | None = None
    semantic_search: bool | None = None
    suggest_connections: bool | None = None


class AiStatus(BaseModel):
    settings: AiSettings
    # Whether a question asked now could be answered, and if not, why not.
    ready: bool
    problem: str | None
    models: list[ModelInfo]
    search_model: Literal["not_installed", "missing", "downloading", "ready", "failed"]
    passages: int
    waiting: int


class PullModel(In):
    name: str = Field(min_length=1, max_length=200, pattern=r"^[\w.:/-]+$")


class Ask(In):
    question: str = Field(min_length=1, max_length=4000)
    conversation_id: str | None = None


class Write(In):
    action: Literal[
        "summarise",
        "rewrite",
        "improve",
        "explain",
        "expand",
        "shorten",
        "actions",
        "checklist",
        "concepts",
        "custom",
    ]
    text: str = Field(max_length=200_000)
    instruction: str = Field(default="", max_length=1000)


class ConversationOut(Out):
    id: str
    title: str
    updated_at: datetime


class ChatMessageOut(Out):
    id: str
    role: Literal["user", "assistant"]
    content: str
    sources: list[dict[str, Any]]
    status: Literal["done", "stopped", "failed"]
    model: str | None
    created_at: datetime

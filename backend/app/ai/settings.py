"""What the user chose for local AI. Stored beside the other settings."""

from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.core.config import Config
from app.models import Setting

KEY = "ai"
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "host.docker.internal"}


class AiSettings(BaseModel):
    model_config = ConfigDict(extra="ignore")

    enabled: bool = True
    provider: Literal["ollama", "openai"] = "ollama"
    base_url: str = Field(default="http://127.0.0.1:11434", max_length=300)
    model: str = Field(default="qwen3.5:4b", max_length=200)
    context_tokens: int = Field(default=8192, ge=2048, le=131072)
    max_tokens: int = Field(default=1024, ge=64, le=8192)
    temperature: float = Field(default=0.3, ge=0, le=2)
    timeout_seconds: int = Field(default=180, ge=10, le=1800)
    semantic_search: bool = True
    # Related pages and tags, offered on a page.
    suggest_connections: bool = True

    @field_validator("base_url")
    @classmethod
    def only_this_computer(cls, value: str) -> str:
        url = urlsplit(value.strip())
        if url.scheme not in ("http", "https") or url.hostname not in LOCAL_HOSTS:
            raise ValueError("The model server must run on this computer.")
        return value.strip().rstrip("/")


def load(db: Session, config: Config) -> AiSettings:
    row = db.get(Setting, KEY)
    return AiSettings.model_validate({"base_url": config.ollama_url, **(row.value if row else {})})


def update(db: Session, config: Config, changes: dict) -> AiSettings:
    merged = AiSettings.model_validate({**load(db, config).model_dump(), **changes})
    row = db.get(Setting, KEY)
    if row:
        row.value = merged.model_dump()
    else:
        db.add(Setting(key=KEY, value=merged.model_dump()))
    db.commit()
    return merged

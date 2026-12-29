"""Agents, and what they did."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime


class Agent(IdMixin, TimestampMixin, Base):
    __tablename__ = "agents"

    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str] = mapped_column(String(300), default="")
    instructions: Mapped[str] = mapped_column(Text)
    # Names from services/agent_tools.py. It can use no others.
    tools: Mapped[list[str]] = mapped_column(JSON, default=list)
    # The tools it always starts with, before it chooses for itself.
    begin_with: Mapped[list[str]] = mapped_column(JSON, default=list)
    # None is the model from Settings.
    model: Mapped[str | None] = mapped_column(String(200))
    max_steps: Mapped[int] = mapped_column(default=6)
    timeout_seconds: Mapped[int] = mapped_column(default=300)
    # "answer" stays with the run, "page" also becomes a new page.
    output: Mapped[str] = mapped_column(String(16), default="answer")
    suggest_tasks: Mapped[bool] = mapped_column(default=False)
    # The text of each link when it was last read, to notice what changed.
    seen: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class AgentRun(IdMixin, TimestampMixin, Base):
    __tablename__ = "agent_runs"

    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), index=True)
    task: Mapped[str] = mapped_column(Text, default="")
    # The page it is about, if it was started from one.
    page_id: Mapped[str | None] = mapped_column(ForeignKey("pages.id", ondelete="SET NULL"))
    # "waiting", "running", "done", "failed" or "cancelled"
    status: Mapped[str] = mapped_column(String(16), default="waiting", index=True)
    attempts: Mapped[int] = mapped_column(default=0)
    # What it did: the tool, what it asked for and what came of it.
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    result: Mapped[str] = mapped_column(Text, default="")
    # Tasks it proposes. The user adds or dismisses each.
    ideas: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    result_page_id: Mapped[str | None] = mapped_column(ForeignKey("pages.id", ondelete="SET NULL"))
    # A living page takes the result itself and isn't read as a source for its own text.
    into_page_id: Mapped[str | None] = mapped_column(ForeignKey("pages.id", ondelete="SET NULL"))
    problem: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(String(200))
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

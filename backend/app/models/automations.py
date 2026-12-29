"""Automations, and every time they ran."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime


class Automation(IdMixin, TimestampMixin, Base):
    __tablename__ = "automations"

    name: Mapped[str] = mapped_column(String(200))
    # Nothing runs before the user switches it on.
    enabled: Mapped[bool] = mapped_column(default=False)
    # {"kind": "schedule", "repeat": rule, "time": "HH:MM", "from": date} or {"kind": an event}
    trigger: Mapped[dict[str, Any]] = mapped_column(JSON)
    # {"field": "text" | "tag" | "project", "value": …}. All must hold.
    conditions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    actions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # When the Mac was off or asleep at the time: "run" once afterwards, or "skip".
    missed: Mapped[str] = mapped_column(String(8), default="run")
    next_run_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    # Why Orbit switched it off by itself.
    problem: Mapped[str | None] = mapped_column(Text)


class AutomationRun(IdMixin, TimestampMixin, Base):
    __tablename__ = "automation_runs"
    __table_args__ = (Index("ix_automation_runs_automation", "automation_id", "created_at"),)

    automation_id: Mapped[str] = mapped_column(ForeignKey("automations.id", ondelete="CASCADE"))
    # One cause runs an automation once, however often it is noticed.
    cause: Mapped[str] = mapped_column(String(200), unique=True)
    reason: Mapped[str] = mapped_column(String(300))
    # What it is about, if it was started by something in the workspace.
    kind: Mapped[str | None] = mapped_column(String(16))
    entity_id: Mapped[str | None]
    # "waiting", "running", "done", "failed", "skipped" or "cancelled"
    status: Mapped[str] = mapped_column(String(16), default="waiting", index=True)
    # Not before this moment.
    due_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    attempts: Mapped[int] = mapped_column(default=0)
    # The actions as they were when it started, each with what came of it.
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    problem: Mapped[str | None] = mapped_column(Text)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

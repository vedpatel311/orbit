"""Tasks, projects, calendar events, tags and the activity log."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime, utcnow


class Project(IdMixin, TimestampMixin, Base):
    __tablename__ = "projects"

    name: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(Text, default="")
    objectives: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="active")
    color: Mapped[str] = mapped_column(String(16), default="violet", server_default="violet")
    start_date: Mapped[date | None]
    due_date: Mapped[date | None]
    position: Mapped[float] = mapped_column(default=0.0)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)


class Milestone(IdMixin, TimestampMixin, Base):
    __tablename__ = "milestones"

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(300))
    due_date: Mapped[date | None]
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    position: Mapped[float] = mapped_column(default=0.0)


class ProjectPage(Base):
    __tablename__ = "project_pages"

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    page_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class Task(IdMixin, TimestampMixin, Base):
    __tablename__ = "tasks"
    __table_args__ = (
        Index("ix_tasks_status_position", "status", "position"),
        CheckConstraint("priority BETWEEN 0 AND 3", name="ck_tasks_priority"),
    )

    title: Mapped[str] = mapped_column(String(500))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="todo")
    priority: Mapped[int] = mapped_column(default=0)
    start_date: Mapped[date | None]
    due_date: Mapped[date | None] = mapped_column(index=True)
    estimate_minutes: Mapped[int | None]
    recurrence: Mapped[str | None] = mapped_column(String(200))
    position: Mapped[float] = mapped_column(default=0.0)
    project_id: Mapped[str | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), index=True
    )
    milestone_id: Mapped[str | None] = mapped_column(
        ForeignKey("milestones.id", ondelete="SET NULL"), index=True
    )
    parent_id: Mapped[str | None] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), index=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)


class TaskDependency(Base):
    __tablename__ = "task_dependencies"

    task_id: Mapped[str] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True
    )
    depends_on_id: Mapped[str] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class TaskPage(Base):
    __tablename__ = "task_pages"

    task_id: Mapped[str] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True
    )
    page_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class TaskCompletion(IdMixin, Base):
    """One row per time a task was finished; a recurring task collects several."""

    __tablename__ = "task_completions"

    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    due_date: Mapped[date | None]
    start_date: Mapped[date | None]
    completed_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)


class Tag(IdMixin, Base):
    __tablename__ = "tags"

    name: Mapped[str] = mapped_column(String(60, collation="NOCASE"), unique=True)


class EntityTag(Base):
    __tablename__ = "entity_tags"
    __table_args__ = (Index("ix_entity_tags_entity", "kind", "entity_id"),)

    tag_id: Mapped[str] = mapped_column(ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    entity_id: Mapped[str] = mapped_column(primary_key=True)


class CalendarEvent(IdMixin, TimestampMixin, Base):
    """All-day events use the two dates (end inclusive); timed events the two instants."""

    __tablename__ = "calendar_events"
    __table_args__ = (UniqueConstraint("ics_uid"),)

    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    location: Mapped[str] = mapped_column(String(300), default="")
    all_day: Mapped[bool] = mapped_column(default=False)
    start_date: Mapped[date | None] = mapped_column(index=True)
    end_date: Mapped[date | None]
    starts_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    ends_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # Repeats follow the wall clock of this zone, so they stay put across DST changes.
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    recurrence: Mapped[str | None] = mapped_column(String(200))
    # Skipped occurrences, as local ISO dates or datetimes in the event's zone.
    excluded: Mapped[list[Any]] = mapped_column(JSON, default=list)
    task_id: Mapped[str | None] = mapped_column(
        ForeignKey("tasks.id", ondelete="SET NULL"), index=True
    )
    ics_uid: Mapped[str | None] = mapped_column(String(300))
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)


class Activity(IdMixin, Base):
    __tablename__ = "activity_log"
    __table_args__ = (Index("ix_activity_entity", "kind", "entity_id"),)

    kind: Mapped[str] = mapped_column(String(16))
    entity_id: Mapped[str]
    project_id: Mapped[str | None] = mapped_column(index=True)
    action: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)

"""Pages that an agent keeps up to date."""

from datetime import datetime

from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime


class LivingPage(IdMixin, TimestampMixin, Base):
    __tablename__ = "living_pages"

    page_id: Mapped[str] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), unique=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id", ondelete="CASCADE"), index=True)
    task: Mapped[str] = mapped_column(Text, default="")
    # A repeat rule and a wall clock time. Without a rule it is only refreshed by hand.
    repeat: Mapped[str | None] = mapped_column(String(200))
    time: Mapped[str] = mapped_column(String(5), default="08:00")
    paused: Mapped[bool] = mapped_column(default=False)
    next_run_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    # The agent's work that will become the next text.
    run_id: Mapped[str | None] = mapped_column(ForeignKey("agent_runs.id", ondelete="SET NULL"))
    # Whether the user asked for it and is waiting.
    by_hand: Mapped[bool] = mapped_column(default=False)
    # The work the present text came from, for its sources.
    shown_run_id: Mapped[str | None] = mapped_column(
        ForeignKey("agent_runs.id", ondelete="SET NULL")
    )
    refreshed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # The page as it was before the last refresh.
    undo_revision_id: Mapped[str | None] = mapped_column(
        ForeignKey("page_revisions.id", ondelete="SET NULL")
    )
    failures: Mapped[int] = mapped_column(default=0)
    problem: Mapped[str | None] = mapped_column(Text)

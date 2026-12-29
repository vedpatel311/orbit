"""What the user decided about suggested connections and tags."""

from datetime import datetime

from sqlalchemy import JSON, CheckConstraint, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UTCDateTime, utcnow


class PageConnection(Base):
    """Two pages the user connected. It has no direction, so the smaller id comes first."""

    __tablename__ = "page_connections"
    __table_args__ = (CheckConstraint("first_id < second_id", name="ck_page_connections_order"),)

    first_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True
    )
    second_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Dismissal(Base):
    """A suggestion the user turned down for this page, so it isn't made again."""

    __tablename__ = "dismissals"

    page_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True
    )
    # "page" with the other page's id, or "tag" with the tag's name in lower case
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    value: Mapped[str] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Feedback(Base):
    """A suggested connection the user accepted or dismissed, and what spoke for it at the time."""

    __tablename__ = "feedback"

    first_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True
    )
    second_id: Mapped[str] = mapped_column(
        ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    accepted: Mapped[bool]
    # By name, as services/learning.py measured them.
    features: Mapped[dict[str, float]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime, utcnow


class Page(IdMixin, TimestampMixin, Base):
    __tablename__ = "pages"
    __table_args__ = (Index("ix_pages_parent_position", "parent_id", "position"),)

    parent_id: Mapped[str | None] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(default=0)
    title: Mapped[str] = mapped_column(String(500), default="")
    icon: Mapped[str | None] = mapped_column(String(64))
    cover_file_id: Mapped[str | None] = mapped_column(ForeignKey("files.id", ondelete="SET NULL"))
    content: Mapped[list[Any]] = mapped_column(JSON, default=list)
    plain_text: Mapped[str] = mapped_column(Text, default="")
    # Bumped on every content or title save; clients send it back to detect conflicts.
    version: Mapped[int] = mapped_column(default=1)
    is_favorite: Mapped[bool] = mapped_column(default=False)
    last_opened_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)
    # The page whose deletion trashed this one, so a restore brings back the same set.
    deleted_root_id: Mapped[str | None] = mapped_column(index=True)


class PageRevision(IdMixin, Base):
    __tablename__ = "page_revisions"
    __table_args__ = (Index("ix_page_revisions_page_created", "page_id", "created_at"),)

    page_id: Mapped[str] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(500))
    content: Mapped[list[Any]] = mapped_column(JSON)
    plain_text: Mapped[str] = mapped_column(Text)
    page_version: Mapped[int]
    reason: Mapped[str] = mapped_column(String(32), default="autosave")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class PageLink(IdMixin, Base):
    """An explicit link written by the user inside a page."""

    __tablename__ = "page_links"
    __table_args__ = (UniqueConstraint("source_id", "target_id"),)

    source_id: Mapped[str] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    target_id: Mapped[str] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), index=True)


class File(IdMixin, TimestampMixin, Base):
    __tablename__ = "files"

    name: Mapped[str] = mapped_column(String(255))
    mime: Mapped[str] = mapped_column(String(127))
    size: Mapped[int]
    sha256: Mapped[str] = mapped_column(String(64), unique=True)
    folder: Mapped[str] = mapped_column(String(100), default="", server_default="")
    # "waiting" to be read, "read", "none" for kinds without text, or "problem"
    text_state: Mapped[str] = mapped_column(
        String(16), default="waiting", server_default="waiting", index=True
    )
    problem: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)


class FileLink(Base):
    """A file the user put with a page or project, besides those shown inside a page."""

    __tablename__ = "file_links"

    file_id: Mapped[str] = mapped_column(
        ForeignKey("files.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    entity_id: Mapped[str] = mapped_column(String(32), primary_key=True, index=True)


class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)

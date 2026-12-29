"""Databases the user designs: columns and views as data, and one row per record."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime


class CustomDatabase(IdMixin, TimestampMixin, Base):
    __tablename__ = "databases"

    name: Mapped[str] = mapped_column(String(200))
    # What the title of a record is called, such as "Company".
    title_name: Mapped[str] = mapped_column(String(100), default="Name")
    # {"id", "name", "type", "options": [{"id", "name", "color"}], "target"}
    properties: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # {"id", "name", "kind", "group_by", "date_by", "sorts", "filters", "hidden"}
    views: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)


class DatabaseRecord(IdMixin, TimestampMixin, Base):
    __tablename__ = "database_records"
    __table_args__ = (Index("ix_database_records_order", "database_id", "position"),)

    database_id: Mapped[str] = mapped_column(ForeignKey("databases.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(default=0)
    title: Mapped[str] = mapped_column(String(500), default="")
    # By property id. Values of removed properties stay, so that removing one can be undone.
    values: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)

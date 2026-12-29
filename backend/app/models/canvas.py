"""Canvases: cards placed freely, and the lines between them."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime


class Canvas(IdMixin, TimestampMixin, Base):
    __tablename__ = "canvases"

    name: Mapped[str] = mapped_column(String(200), default="")
    # {"id", "kind", "x", "y", "w", "h", "text", "color", "page_id", "file_id"}
    cards: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # {"id", "source", "target", "label"}
    links: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # Bumped when cards or links are saved; clients send it back to detect conflicts.
    version: Mapped[int] = mapped_column(default=1)
    deleted_at: Mapped[datetime | None] = mapped_column(UTCDateTime, index=True)

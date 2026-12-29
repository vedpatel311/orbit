"""Things dropped in to be sorted later."""

from typing import Any

from sqlalchemy import JSON, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin


class InboxItem(IdMixin, TimestampMixin, Base):
    __tablename__ = "inbox_items"

    # "text", "link" or "file"
    kind: Mapped[str] = mapped_column(String(16))
    # What the user typed, or the link. Never changed by reading it.
    original: Mapped[str] = mapped_column(Text, default="")
    file_id: Mapped[str | None] = mapped_column(ForeignKey("files.id"), index=True)
    title: Mapped[str] = mapped_column(String(500), default="")
    # What could be read from the file or the linked page.
    text: Mapped[str] = mapped_column(Text, default="")
    # "waiting" to be read, "ready" for the user, then "filed" or "archived"
    status: Mapped[str] = mapped_column(String(16), default="waiting", index=True)
    # Changes when there is something new to read, so an older reading is recognised and dropped.
    token: Mapped[str]
    attempts: Mapped[int] = mapped_column(default=0)
    suggestion: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
    # Why it couldn't be read, for the user.
    problem: Mapped[str | None] = mapped_column(Text)
    # What filing it created, so that it can be undone.
    filed_as: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)

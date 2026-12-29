"""Search vectors and assistant conversations."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin, UTCDateTime, utcnow


class Chunk(IdMixin, Base):
    """A passage of a searchable item, with its vector."""

    __tablename__ = "chunks"
    __table_args__ = (Index("ix_chunks_entity", "kind", "entity_id"),)

    kind: Mapped[str] = mapped_column(String(16))
    entity_id: Mapped[str]
    ordinal: Mapped[int]
    text: Mapped[str] = mapped_column(Text)
    # Of the model, title and text: an unchanged passage keeps its vector.
    digest: Mapped[str] = mapped_column(String(64))
    vector: Mapped[bytes] = mapped_column(LargeBinary)


class SearchRow(Base):
    """Where an item stands in the text index, which can't be looked up by item itself."""

    __tablename__ = "search_rows"

    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    entity_id: Mapped[str] = mapped_column(primary_key=True)
    row: Mapped[int]


class IndexTask(Base):
    """Something whose passages are out of date. Written in the same transaction as the change."""

    __tablename__ = "index_queue"

    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    entity_id: Mapped[str] = mapped_column(primary_key=True)
    # Changes on every edit, so work based on older text is recognised and repeated.
    token: Mapped[str]


class Conversation(IdMixin, TimestampMixin, Base):
    __tablename__ = "conversations"

    title: Mapped[str] = mapped_column(String(200))


class ChatMessage(IdMixin, Base):
    __tablename__ = "chat_messages"

    conversation_id: Mapped[str] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(16))
    content: Mapped[str] = mapped_column(Text)
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    # "done", "stopped" by the user, or "failed"
    status: Mapped[str] = mapped_column(String(16), default="done")
    model: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

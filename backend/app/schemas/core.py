from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PageSummary(Out):
    id: str
    parent_id: str | None
    position: int
    title: str
    icon: str | None
    is_favorite: bool
    created_at: datetime
    updated_at: datetime
    last_opened_at: datetime | None
    deleted_at: datetime | None


class PageOut(PageSummary):
    content: list[Any]
    cover_file_id: str | None
    version: int


class PageCreate(In):
    title: str = Field(default="", max_length=500)
    parent_id: str | None = None
    icon: str | None = Field(default=None, max_length=64)
    content: list[Any] = []


class PageSave(In):
    base_version: int
    title: str | None = Field(default=None, max_length=500)
    content: list[Any] | None = None
    # Always keep the replaced version in history, e.g. when overwriting after a conflict.
    keep_replaced: bool = False


class PageMeta(In):
    icon: str | None = Field(default=None, max_length=64)
    cover_file_id: str | None = None
    is_favorite: bool = False


class PageMove(In):
    parent_id: str | None = None
    index: int = Field(default=0, ge=0)


class MarkdownImport(In):
    markdown: str = Field(max_length=5_000_000)
    title: str = Field(default="", max_length=500)
    parent_id: str | None = None


class RevisionSummary(Out):
    id: str
    title: str
    page_version: int
    reason: str
    created_at: datetime


class RevisionOut(RevisionSummary):
    content: list[Any]


class Backlink(Out):
    id: str
    title: str
    icon: str | None


class FileOut(Out):
    id: str
    name: str
    mime: str
    size: int
    created_at: datetime


class SearchHit(BaseModel):
    kind: str
    entity_id: str
    title: str
    title_marked: str
    snippet: str
    match: Literal["keyword", "meaning"] = "keyword"


HomeSection = Literal["today", "deadlines", "projects", "recent", "favourites"]


class Preferences(BaseModel):
    model_config = ConfigDict(extra="ignore")

    display_name: str = Field(default="", max_length=80)
    theme: Literal["system", "light", "dark"] = "system"
    editor_width: Literal["normal", "wide"] = "normal"
    week_start: Literal["monday", "sunday"] = "monday"
    home_hidden: list[HomeSection] = []


class PreferencesPatch(In):
    display_name: str | None = Field(default=None, max_length=80)
    theme: Literal["system", "light", "dark"] | None = None
    editor_width: Literal["normal", "wide"] | None = None
    week_start: Literal["monday", "sunday"] | None = None
    home_hidden: list[HomeSection] | None = None


class BackupOut(BaseModel):
    name: str
    size: int
    created_at: datetime


class Health(BaseModel):
    status: Literal["ok"]
    version: str
    pages: int
    data_dir: str

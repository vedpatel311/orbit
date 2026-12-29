from datetime import datetime
from typing import Any, Literal

from pydantic import Field

from app.schemas.core import In, Out

Type = Literal[
    "text",
    "number",
    "date",
    "checkbox",
    "select",
    "multi_select",
    "status",
    "url",
    "email",
    "relation",
]
Color = Literal["violet", "blue", "teal", "amber", "rose", "green"]
Id = Field(min_length=1, max_length=64)


class Option(In):
    id: str = Id
    name: str = Field(min_length=1, max_length=100)
    color: Color = "blue"


class Property(In):
    id: str = Id
    name: str = Field(min_length=1, max_length=100)
    type: Type
    options: list[Option] = Field(default=[], max_length=100)
    # For a relation: "pages", or the id of a database.
    target: str | None = Field(default=None, max_length=64)


class Sort(In):
    # A property's id, or "title".
    by: str = Id
    descending: bool = False


class Filter(In):
    by: str = Id
    test: Literal["contains", "is", "is_not", "empty", "not_empty", "more", "less"]
    value: str | float | bool | None = None


class View(In):
    id: str = Id
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["table", "board", "list", "calendar"]
    group_by: str | None = Field(default=None, max_length=64)
    date_by: str | None = Field(default=None, max_length=64)
    sorts: list[Sort] = Field(default=[], max_length=5)
    filters: list[Filter] = Field(default=[], max_length=20)
    hidden: list[str] = Field(default=[], max_length=100)


class DatabaseIn(In):
    name: str = Field(min_length=1, max_length=200)
    title_name: str = Field(default="Name", min_length=1, max_length=100)
    properties: list[Property] = Field(default=[], max_length=60)
    views: list[View] = Field(default=[], max_length=30)


class DatabasePatch(In):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    title_name: str | None = Field(default=None, min_length=1, max_length=100)
    properties: list[Property] | None = Field(default=None, max_length=60)
    views: list[View] | None = Field(default=None, min_length=1, max_length=30)
    # Go on although values that don't fit a column's new type are lost.
    lose_values: bool = False


class DatabaseSummary(Out):
    id: str
    name: str
    records: int
    updated_at: datetime


class RecordIn(In):
    title: str = Field(default="", max_length=500)
    values: dict[str, Any] = {}


class RecordPatch(In):
    title: str | None = Field(default=None, max_length=500)
    values: dict[str, Any] | None = None
    # Its new place: before this record, or at the end for "".
    before_id: str | None = None


class RecordOut(Out):
    id: str
    database_id: str
    title: str
    values: dict[str, Any]
    created_at: datetime
    updated_at: datetime


class DatabaseOut(Out):
    id: str
    name: str
    title_name: str
    properties: list[Property]
    views: list[View]
    records: list[RecordOut]
    # Titles of what relations point to, by id.
    linked: dict[str, str]


class Wish(In):
    text: str = Field(min_length=3, max_length=1000)

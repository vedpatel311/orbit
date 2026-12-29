from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field

from app.schemas.core import In, Out

Id = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]
Place = Annotated[float, Field(ge=-1e6, le=1e6, allow_inf_nan=False)]
Size = Annotated[float, Field(ge=20, le=20_000, allow_inf_nan=False)]


class Card(In):
    id: Id
    kind: Literal["text", "page", "image", "group"]
    x: Place
    y: Place
    w: Size
    h: Size
    # What a text card says, a group's name, or an image's description.
    text: str = Field(default="", max_length=10_000)
    color: Literal["blue", "teal", "green", "amber", "rose", "violet"] | None = None
    page_id: Id | None = None
    file_id: Id | None = None


class CanvasLink(In):
    id: Id
    source: Id
    target: Id
    label: str = Field(default="", max_length=200)


class CanvasIn(In):
    name: str = Field(default="", max_length=200)


class CanvasPatch(In):
    name: str | None = Field(default=None, max_length=200)
    cards: list[Card] | None = Field(default=None, max_length=2000)
    links: list[CanvasLink] | None = Field(default=None, max_length=5000)
    # The version the cards and links are based on.
    version: int | None = None


class CanvasSummary(Out):
    id: str
    name: str
    cards: int
    updated_at: datetime


class PageBrief(Out):
    title: str
    icon: str | None
    text: str


class CanvasOut(Out):
    id: str
    name: str
    cards: list[Card]
    links: list[CanvasLink]
    version: int
    # The pages on it, by id.
    pages: dict[str, PageBrief]


class Chosen(In):
    # None means every card.
    cards: list[Id] | None = Field(default=None, max_length=2000)


class CardGroup(Out):
    name: str
    cards: list[str]


class Connection(Out):
    source: str
    target: str
    label: str


class Idea(Out):
    text: str
    # The card or branch it belongs to.
    parent: str | None


class MapFrom(In):
    page_id: Id


class Branch(Out):
    text: str
    children: list[str]


class MindMap(Out):
    title: str
    branches: list[Branch]


class NewPage(Out):
    page_id: str

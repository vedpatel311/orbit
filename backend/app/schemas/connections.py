from typing import Literal

from pydantic import Field

from app.schemas.core import In, Out


class PageTags(In):
    tags: list[str] = Field(max_length=30)


class Dismiss(In):
    kind: Literal["page", "tag"]
    value: str = Field(min_length=1, max_length=60)
    dismissed: bool = True


class BriefPage(Out):
    id: str
    title: str
    icon: str | None


class RelatedPage(BriefPage):
    score: float
    # The two passages that are most alike, as the reason.
    here: str
    there: str
    shared_tags: list[str]


class SuggestedTag(Out):
    name: str
    score: float
    # Titles of similar pages that have it. Empty when the page itself mentions it.
    because: list[str]


class Connections(Out):
    tags: list[str]
    suggested_tags: list[SuggestedTag]
    connected: list[BriefPage]
    related: list[RelatedPage]

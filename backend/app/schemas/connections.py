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


class GraphNode(Out):
    id: str
    kind: Literal["page", "project", "tag"]
    title: str
    icon: str | None = None
    color: str | None = None


class GraphEdge(Out):
    source: str
    target: str
    # Everything but "suggested" was made by the user.
    kind: Literal["link", "connected", "inside", "project", "tag", "suggested"]
    score: float | None = None


class Topic(Out):
    name: str
    page_ids: list[str]


class Graph(Out):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    topics: list[Topic]
    left_out: int


class LearningOut(Out):
    """What Orbit learned from the answers to its suggested connections."""

    accepted: int
    dismissed: int
    needed: int
    needed_of_each: int
    active: bool
    # Share of pairs of one accepted and one dismissed suggestion that are ranked the right way
    # round: on answers held back from learning, and by likeness alone.
    score: float | None
    baseline: float | None

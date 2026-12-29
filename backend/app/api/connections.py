"""A page's tags and connections, made and suggested."""

from fastapi import APIRouter

from app.api.deps import Ai, Db
from app.core.errors import Invalid
from app.schemas.connections import Connections, Dismiss, Graph, LearningOut, PageTags
from app.services import connections, graph, learning, pages, tags

learning_api = APIRouter(prefix="/learning", tags=["connections"])
router = APIRouter(prefix="/pages/{page_id}", tags=["connections"])
graph_api = APIRouter(prefix="/graph", tags=["connections"])


@graph_api.get("", response_model=Graph)
def knowledge_graph(db: Db, ai: Ai):
    wanted = ai.settings().suggest_connections
    return graph.build(db, ai.active_index() if wanted else None)


@learning_api.get("", response_model=LearningOut)
def learning_state(db: Db):
    learned = learning.learn(db)
    return LearningOut(
        accepted=learned.accepted,
        dismissed=learned.dismissed,
        needed=learning.LEAST_ANSWERS,
        needed_of_each=learning.LEAST_OF_EACH,
        active=learned.active,
        score=learned.score,
        baseline=learned.baseline,
    )


@learning_api.delete("", status_code=204)
def forget_answers(db: Db):
    learning.forget(db)


@router.get("/connections", response_model=Connections)
def page_connections(page_id: str, db: Db, ai: Ai):
    wanted = ai.settings().suggest_connections
    return connections.overview(db, page_id, ai.active_index() if wanted else None)


@router.put("/tags")
def set_tags(page_id: str, body: PageTags, db: Db) -> list[str]:
    return connections.set_tags(db, page_id, body.tags)


@router.post("/tag-ideas")
def tag_ideas(page_id: str, ai: Ai) -> list[str]:
    settings = ai.settings()
    with ai.database.read_session() as db:
        page = pages.get(db, page_id)
        title, text = page.title, page.plain_text[: settings.context_tokens]
        known = [name for name, _ in tags.counts(db)]
        mine = {n.casefold() for n in tags.for_entities(db, "page", [page_id])[page_id]}
    if not title and not text:
        raise Invalid("Write something on this page first.")
    ideas = connections.tag_ideas(ai.provider(), title, text, known)
    return [name for name in ideas if name.casefold() not in mine]


@router.put("/connections/{other_id}", status_code=204)
def connect(page_id: str, other_id: str, db: Db, ai: Ai):
    connections.connect(db, page_id, other_id, ai.active_index())


@router.delete("/connections/{other_id}", status_code=204)
def disconnect(page_id: str, other_id: str, db: Db):
    connections.disconnect(db, page_id, other_id)


@router.post("/dismissals", status_code=204)
def dismiss(page_id: str, body: Dismiss, db: Db, ai: Ai):
    connections.dismiss(db, page_id, body.kind, body.value, body.dismissed, ai.active_index())

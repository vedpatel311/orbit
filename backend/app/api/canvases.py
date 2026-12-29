"""Canvases, and what the model can suggest for them."""

from fastapi import APIRouter

from app.api.deps import Ai, Db
from app.schemas.canvas import (
    CanvasIn,
    CanvasOut,
    CanvasPatch,
    CanvasSummary,
    CardGroup,
    Chosen,
    Connection,
    Idea,
    MapFrom,
    MindMap,
    NewPage,
)
from app.services import canvas_help, canvases

router = APIRouter(prefix="/canvases", tags=["canvases"])


@router.get("", response_model=list[CanvasSummary])
def list_canvases(db: Db):
    return canvases.listing(db)


@router.post("", response_model=CanvasOut, status_code=201)
def create_canvas(body: CanvasIn, db: Db):
    return canvases.describe(db, canvases.create(db, body.name))


@router.get("/{canvas_id}", response_model=CanvasOut)
def get_canvas(canvas_id: str, db: Db):
    return canvases.describe(db, canvases.get(db, canvas_id))


@router.patch("/{canvas_id}", response_model=CanvasOut)
def update_canvas(canvas_id: str, body: CanvasPatch, db: Db):
    return canvases.describe(db, canvases.update(db, canvas_id, body.model_dump()))


@router.delete("/{canvas_id}", status_code=204)
def delete_canvas(canvas_id: str, db: Db):
    canvases.delete(db, canvas_id)


@router.post("/{canvas_id}/page", response_model=NewPage, status_code=201)
def make_page(canvas_id: str, body: Chosen, db: Db):
    """A page from the cards as the user grouped them. Needs no model."""
    canvas = canvases.get(db, canvas_id)
    sections = canvases.by_group(canvas, canvases.chosen(canvas, body.cards))
    return {"page_id": canvases.to_page(db, canvas_id, sections).id}


@router.post("/{canvas_id}/help/page", response_model=NewPage, status_code=201)
def make_ordered_page(canvas_id: str, body: Chosen, ai: Ai):
    sections = canvas_help.sections(ai, canvas_id, body.cards)
    with ai.database.write_session() as db:
        return {"page_id": canvases.to_page(db, canvas_id, sections).id}


@router.post("/{canvas_id}/help/groups", response_model=list[CardGroup])
def suggest_groups(canvas_id: str, body: Chosen, ai: Ai):
    return canvas_help.group(ai, canvas_id, body.cards)


@router.post("/{canvas_id}/help/connections", response_model=list[Connection])
def suggest_connections(canvas_id: str, body: Chosen, ai: Ai):
    return canvas_help.connect(ai, canvas_id, body.cards)


@router.post("/{canvas_id}/help/concepts", response_model=list[Idea])
def find_concepts(canvas_id: str, body: Chosen, ai: Ai):
    return canvas_help.concepts(ai, canvas_id, body.cards)


@router.post("/help/mind-map", response_model=MindMap)
def map_page(body: MapFrom, ai: Ai):
    return canvas_help.mind_map(ai, body.page_id)

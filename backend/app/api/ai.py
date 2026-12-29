"""Local AI: settings and health, models, and the assistant."""

import json
import logging
from collections.abc import Iterable, Iterator
from itertools import chain

from anyio import CancelScope
from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app.ai import settings as ai_settings
from app.ai.provider import ModelUnavailable, OllamaProvider
from app.api.deps import Ai, Conf, Db
from app.core.errors import Invalid, OrbitError
from app.schemas.ai import (
    AiSettingsPatch,
    AiStatus,
    Ask,
    ChatMessageOut,
    ConversationOut,
    PullModel,
    Write,
)
from app.services import assistant, writing

log = logging.getLogger("orbit")
router = APIRouter(prefix="/ai", tags=["ai"])


class EventStream(StreamingResponse):
    """Closes its events however the response ends, so that an answer the reader walked away from
    stops the model and is stored."""

    def __init__(self, events: Iterator[dict], *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.events = events

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            with CancelScope(shield=True):
                await run_in_threadpool(self.events.close)


def stream(events: Iterator[dict]) -> StreamingResponse:
    """Server-sent events. A failure before the first event is an ordinary error response."""
    first = next(events, None)

    def lines(items: Iterable[dict]):
        try:
            for item in items:
                yield f"data: {json.dumps(item)}\n\n"
        except OrbitError as e:
            yield f"data: {json.dumps({'type': 'error', 'message': e.message})}\n\n"
        except Exception:
            log.exception("A streamed answer failed")
            message = "Something went wrong in Orbit."
            yield f"data: {json.dumps({'type': 'error', 'message': message})}\n\n"

    items = chain([first], events) if first is not None else events
    return EventStream(
        events, lines(items), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )


@router.get("/status", response_model=AiStatus)
def status(ai: Ai):
    settings = ai.settings()
    models, problem = [], None
    try:
        models = ai.provider_for(settings).models()
        if settings.model not in {m.name for m in models}:
            problem = f"The model “{settings.model}” isn't installed."
    except ModelUnavailable as e:
        problem = e.message
    with ai.database.read_session() as db:
        progress = ai.index.progress(db)
    return AiStatus(
        settings=settings,
        ready=problem is None,
        problem=problem,
        models=models,
        search_model=ai.embedder.state,
        **progress,
    )


@router.patch("/settings", response_model=ai_settings.AiSettings)
def patch_settings(body: AiSettingsPatch, db: Db, config: Conf):
    try:
        changes = body.model_dump(exclude_unset=True, exclude_none=True)
        return ai_settings.update(db, config, changes)
    except ValidationError as e:
        raise Invalid(e.errors()[0]["msg"].removeprefix("Value error, ")) from e


@router.post("/models")
def pull_model(body: PullModel, ai: Ai):
    provider = ai.provider()
    if not isinstance(provider, OllamaProvider):
        raise Invalid("Orbit can only download models through Ollama.")
    return stream(provider.pull(body.name))


@router.post("/search-model", status_code=202)
def download_search_model(ai: Ai):
    if ai.embedder.state == "not_installed":
        raise Invalid("Run ./scripts/setup.sh --ai first, then restart Orbit.")
    ai.embedder.download()


@router.post("/reindex", status_code=202)
def reindex(ai: Ai, db: Db):
    ai.index.rebuild(db)


@router.post("/ask")
def ask(body: Ask, ai: Ai):
    return stream(assistant.ask(ai, body.question, body.conversation_id))


@router.post("/write")
def write(body: Write, ai: Ai):
    return stream(writing.write(ai, body.action, body.text, body.instruction))


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(db: Db):
    return assistant.conversations(db)


@router.get("/conversations/{conversation_id}", response_model=list[ChatMessageOut])
def read_conversation(conversation_id: str, db: Db):
    return assistant.messages(db, assistant.get(db, conversation_id).id)


@router.delete("/conversations/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: str, db: Db):
    assistant.delete(db, conversation_id)

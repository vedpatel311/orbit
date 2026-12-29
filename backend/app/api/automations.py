"""Automations and their history."""

from fastapi import APIRouter

from app.api.deps import Ai, Db
from app.schemas.automations import (
    AutomationIn,
    AutomationOut,
    AutomationPatch,
    AutomationRunOut,
    Draft,
    Wish,
)
from app.services import automation_draft, automations

router = APIRouter(prefix="/automations", tags=["automations"])
runs_api = APIRouter(prefix="/automation-runs", tags=["automations"])


@router.get("", response_model=list[AutomationOut])
def list_automations(db: Db):
    return automations.listing(db)


@router.post("", response_model=AutomationOut, status_code=201)
def create_automation(body: AutomationIn, db: Db):
    return automations.create(db, body.model_dump(mode="json", by_alias=True))


@router.post("/draft", response_model=Draft)
def draft_automation(body: Wish, ai: Ai):
    return automation_draft.draft(ai, body.text)


@router.patch("/{automation_id}", response_model=AutomationOut)
def update_automation(automation_id: str, body: AutomationPatch, db: Db):
    changes = body.model_dump(mode="json", by_alias=True, exclude_unset=True)
    return automations.update(
        db, automation_id, {k: v for k, v in changes.items() if v is not None}
    )


@router.delete("/{automation_id}", status_code=204)
def delete_automation(automation_id: str, db: Db):
    automations.delete(db, automation_id)


@router.post("/{automation_id}/run", response_model=AutomationRunOut, status_code=202)
def run_automation(automation_id: str, db: Db):
    return automations.run_now(db, automation_id)


@runs_api.get("", response_model=list[AutomationRunOut])
def list_runs(db: Db, automation_id: str | None = None):
    return automations.runs(db, automation_id)


@runs_api.post("/{run_id}/cancel", response_model=AutomationRunOut)
def cancel_run(run_id: str, db: Db):
    return automations.cancel(db, run_id)

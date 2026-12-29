"""Agents and their runs. A run is only queued here; it works in the background."""

from fastapi import APIRouter

from app.api.deps import Db
from app.schemas.agents import AgentIn, AgentOut, AgentPatch, Decision, RunIn, RunOut, ToolOut
from app.services import agents
from app.services.agent_tools import TOOLS

router = APIRouter(prefix="/agents", tags=["agents"])
runs_api = APIRouter(prefix="/agent-runs", tags=["agents"])


@router.get("", response_model=list[AgentOut])
def list_agents(db: Db):
    return agents.listing(db)


@router.get("/tools", response_model=list[ToolOut])
def list_tools():
    return list(TOOLS.values())


@router.post("", response_model=AgentOut, status_code=201)
def create_agent(body: AgentIn, db: Db):
    return agents.create(db, body.model_dump())


@router.patch("/{agent_id}", response_model=AgentOut)
def update_agent(agent_id: str, body: AgentPatch, db: Db):
    changes = body.model_dump(exclude_unset=True)
    # Only the model can be emptied, which means the one from Settings.
    return agents.update(
        db, agent_id, {k: v for k, v in changes.items() if v is not None or k == "model"}
    )


@router.delete("/{agent_id}", status_code=204)
def delete_agent(agent_id: str, db: Db):
    agents.delete(db, agent_id)


@router.post("/{agent_id}/runs", response_model=RunOut, status_code=202)
def start_run(agent_id: str, body: RunIn, db: Db):
    return agents.start(db, agent_id, body.task, body.page_id)


@runs_api.get("", response_model=list[RunOut])
def list_runs(db: Db, agent_id: str | None = None):
    return agents.runs(db, agent_id)


@runs_api.get("/{run_id}", response_model=RunOut)
def read_run(run_id: str, db: Db):
    return agents.get_run(db, run_id)


@runs_api.post("/{run_id}/cancel", response_model=RunOut)
def cancel_run(run_id: str, db: Db):
    return agents.cancel(db, run_id)


@runs_api.post("/{run_id}/ideas/{number}", response_model=RunOut)
def decide(run_id: str, number: int, body: Decision, db: Db):
    changes = body.model_dump(exclude_unset=True, exclude={"accept"})
    return agents.decide(db, run_id, number, body.accept, changes)


@runs_api.delete("/{run_id}", status_code=204)
def delete_run(run_id: str, db: Db):
    agents.delete_run(db, run_id)

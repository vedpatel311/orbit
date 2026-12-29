"""Pages that an agent keeps up to date."""

from fastapi import APIRouter

from app.api.deps import Db
from app.schemas.living import LivingIn, LivingOut
from app.services import living

router = APIRouter(prefix="/pages/{page_id}/living", tags=["living pages"])


@router.get("", response_model=LivingOut | None)
def get_living(page_id: str, db: Db):
    return living.describe(db, page_id)


@router.put("", response_model=LivingOut)
def set_up_living(page_id: str, body: LivingIn, db: Db):
    living.set_up(db, page_id, body.model_dump())
    return living.describe(db, page_id)


@router.delete("", status_code=204)
def stop_living(page_id: str, db: Db):
    living.stop(db, page_id)


@router.post("/refresh", response_model=LivingOut, status_code=202)
def refresh_living(page_id: str, db: Db):
    living.refresh(db, page_id)
    return living.describe(db, page_id)


@router.post("/undo", response_model=LivingOut)
def undo_living(page_id: str, db: Db):
    living.undo(db, page_id)
    return living.describe(db, page_id)

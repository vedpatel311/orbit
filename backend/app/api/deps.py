from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.ai.runtime import AiRuntime
from app.core.config import Config
from app.core.db import get_db


def get_app_config(request: Request) -> Config:
    return request.app.state.config


def get_ai(request: Request) -> AiRuntime:
    return request.app.state.ai


Db = Annotated[Session, Depends(get_db)]
Conf = Annotated[Config, Depends(get_app_config)]
# Opens its own short sessions, so routes that wait for a model use this and not Db.
Ai = Annotated[AiRuntime, Depends(get_ai)]

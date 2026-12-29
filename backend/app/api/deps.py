from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import Config
from app.core.db import get_db


def get_app_config(request: Request) -> Config:
    return request.app.state.config


Db = Annotated[Session, Depends(get_db)]
Conf = Annotated[Config, Depends(get_app_config)]

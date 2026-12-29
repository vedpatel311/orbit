"""Turns "track my job applications" into a design to look over. Nothing is stored."""

from typing import Literal

from pydantic import BaseModel, Field

from app.ai.provider import complete_as
from app.ai.runtime import AiRuntime
from app.core.db import new_id
from app.services import databases
from app.services.databases import CHOICES, option

RULES = """Design a small database from the user's description.

name: a short name for the database.
title: the main column, holding the name of who or what a record is about. Use the user's own word \
for it if they name one, or else what one record is called.
columns: every other thing the user wants to keep. Include each one they name, and add none they \
don't need. Don't repeat the title.

Types:
- text: words, notes.
- number: amounts, prices, ratings.
- date: a day.
- checkbox: yes or no.
- select: one of a few fixed choices.
- multi_select: several of a few fixed choices.
- status: the stage something is in.
- url: a web address.
- email: an email address.

choices: only for select, multi_select and status, two to seven short ones in natural order."""


class Column(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    type: Literal[
        "text", "number", "date", "checkbox", "select", "multi_select", "status", "url", "email"
    ]
    choices: list[str] = Field(default=[], max_length=12)


class Design(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=60)
    columns: list[Column] = Field(max_length=20)


def draft(ai: AiRuntime, wish: str) -> dict:
    messages = [{"role": "system", "content": RULES}, {"role": "user", "content": wish}]
    design = complete_as(ai.provider(), messages, Design, 1200)
    title = _tidy(design.title)
    # Every record has a title already, whatever it is called.
    seen = {title.casefold(), "title", "name"}
    properties = []
    for column in design.columns:
        name = _tidy(column.name)
        if not name or name.casefold() in seen:
            continue
        seen.add(name.casefold())
        options = []
        if column.type in CHOICES:
            choices = list(dict.fromkeys(_tidy(c) for c in column.choices if c.strip()))
            if not choices and column.type == "status":
                choices = ["To do", "In progress", "Done"]
            options = [option(c[:100], n) for n, c in enumerate(choices)]
        properties.append(
            {
                "id": new_id(),
                "name": name,
                "type": column.type,
                "options": options,
                "target": None,
            }
        )
    return {
        "name": _tidy(design.name),
        "title_name": title,
        "properties": properties,
        "views": databases.fitting_views(properties),
    }


def _tidy(text: str) -> str:
    text = " ".join(text.replace("_", " ").split())
    return text[:1].upper() + text[1:]

"""Databases the user designs. Every value is checked against its column before it is stored."""

import copy
import math
import re
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import new_id, utcnow
from app.core.errors import Conflict, Invalid, NotFound
from app.models import CustomDatabase, DatabaseRecord, Page
from app.services import causes, search

KIND = "record"
MOST_RECORDS = 10_000
CHOICES = ("select", "multi_select", "status")
COLORS = ("blue", "teal", "green", "amber", "rose", "violet")
EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
YES, NO = ("true", "yes", "x", "✓", "done"), ("false", "no", "")


# --- Values ------------------------------------------------------------------


def option(name: str, n: int) -> dict:
    return {"id": new_id(), "name": name, "color": COLORS[n % len(COLORS)]}


def check(prop: dict, value: Any) -> Any:
    """The value as it is stored, or None for nothing. Refuses what doesn't fit the column."""
    if value is None or value == "" or value == []:
        return None
    kind, name = prop["type"], prop["name"]
    if kind == "checkbox":
        if not isinstance(value, bool):
            raise Invalid(f"“{name}” is either ticked or not.")
        return value or None
    if kind == "number":
        if (
            isinstance(value, bool)
            or not isinstance(value, int | float)
            or not math.isfinite(value)
        ):
            raise Invalid(f"“{name}” needs a number.")
        return value
    if kind in ("multi_select", "relation"):
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise Invalid(f"“{name}” needs a list.")
        value = list(dict.fromkeys(value))[:200]
        if kind == "multi_select":
            known = {o["id"] for o in prop["options"]}
            if not set(value) <= known:
                raise Invalid(f"“{name}” doesn't have this choice.")
        return value
    if not isinstance(value, str):
        raise Invalid(f"“{name}” needs text.")
    value = value.strip()
    if kind in ("select", "status"):
        if value not in {o["id"] for o in prop["options"]}:
            raise Invalid(f"“{name}” doesn't have this choice.")
    elif kind == "date":
        try:
            value = date.fromisoformat(value).isoformat()
        except ValueError:
            raise Invalid(f"“{name}” needs a date.") from None
    elif kind == "url":
        if not re.match(r"https?://\S+$", value, re.I):
            raise Invalid(f"“{name}” needs a web address that starts with https://.")
    elif kind == "email" and not EMAIL.fullmatch(value):
        raise Invalid(f"“{name}” needs an email address.")
    return value[:10_000] or None


def as_text(prop: dict, value: Any, linked: dict[str, str] | None = None) -> str:
    if value is None:
        return ""
    if prop["type"] == "checkbox":
        return "Yes" if value else ""
    if prop["type"] == "number":
        return f"{value:.12g}" if isinstance(value, float) else str(value)
    names = {o["id"]: o["name"] for o in prop["options"]}
    if prop["type"] in ("select", "status"):
        return names.get(value, "")
    if prop["type"] == "multi_select":
        return ", ".join(names[v] for v in value if v in names)
    if prop["type"] == "relation":
        return ", ".join((linked or {})[v] for v in value if v in (linked or {}))
    return value


def from_text(prop: dict, text: str) -> Any:
    """Reads what someone wrote, for imports and changed columns. May refuse it."""
    text = text.strip()
    if not text:
        return None
    kind = prop["type"]
    if kind == "checkbox":
        if text.casefold() in YES + NO:
            return text.casefold() in YES or None
        raise Invalid("This is neither yes nor no.")
    if kind == "number":
        plain = text.replace(" ", "")
        if re.fullmatch(r"[-+]?\d{1,3}(,\d{3})+(\.\d+)?", plain):
            plain = plain.replace(",", "")
        if not re.fullmatch(r"[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?", plain, re.I):
            raise Invalid("This isn't a number.")
        number = float(plain)
        return check(prop, int(number) if number.is_integer() and abs(number) < 1e15 else number)
    if kind in CHOICES:
        ids = {o["name"].casefold(): o["id"] for o in prop["options"]}
        parts = (
            [text] if kind != "multi_select" else [p for p in re.split(r"\s*[,;]\s*", text) if p]
        )
        if not all(p.casefold() in ids for p in parts):
            raise Invalid("There is no such choice.")
        found = [ids[p.casefold()] for p in parts]
        return check(prop, found if kind == "multi_select" else found[0])
    if kind == "relation":
        raise Invalid("Links can't be read from text.")
    return check(prop, text)


def shown(prop: dict, value: Any) -> Any:
    """Leaves out choices that were removed from the column."""
    if prop["type"] in CHOICES and value is not None:
        known = {o["id"] for o in prop["options"]}
        if prop["type"] == "multi_select":
            return [v for v in value if v in known] or None
        return value if value in known else None
    return value


# --- Databases ---------------------------------------------------------------


def get(db: Session, database_id: str) -> CustomDatabase:
    found = db.get(CustomDatabase, database_id)
    if found is None or found.deleted_at:
        raise NotFound("This database doesn't exist or was deleted.")
    return found


def listing(db: Session) -> list[dict]:
    count = (
        select(func.count())
        .where(DatabaseRecord.database_id == CustomDatabase.id, DatabaseRecord.deleted_at.is_(None))
        .scalar_subquery()
    )
    query = select(CustomDatabase, count).where(CustomDatabase.deleted_at.is_(None))
    return [
        {"id": d.id, "name": d.name, "records": n, "updated_at": d.updated_at}
        for d, n in db.execute(query.order_by(CustomDatabase.name))
    ]


def records(db: Session, database_id: str) -> list[DatabaseRecord]:
    query = select(DatabaseRecord).where(
        DatabaseRecord.database_id == database_id, DatabaseRecord.deleted_at.is_(None)
    )
    return list(db.scalars(query.order_by(DatabaseRecord.position, DatabaseRecord.id)))


def describe(db: Session, database: CustomDatabase) -> dict:
    rows = records(db, database.id)
    return {
        **{c: getattr(database, c) for c in ("id", "name", "title_name", "properties", "views")},
        "records": [describe_record(database, r) for r in rows],
        "linked": _linked(db, database, rows),
    }


def describe_record(database: CustomDatabase, record: DatabaseRecord) -> dict:
    values = {p["id"]: shown(p, record.values.get(p["id"])) for p in database.properties}
    names = ("id", "database_id", "title", "created_at", "updated_at")
    return {
        **{c: getattr(record, c) for c in names},
        "values": {k: v for k, v in values.items() if v is not None},
    }


def _linked(db: Session, database: CustomDatabase, rows: list[DatabaseRecord]) -> dict[str, str]:
    related = [p["id"] for p in database.properties if p["type"] == "relation"]
    ids = {i for r in rows for p in related for i in r.values.get(p) or []}
    found = {}
    for model in (Page, DatabaseRecord) if ids else ():
        query = select(model.id, model.title).where(model.id.in_(ids), model.deleted_at.is_(None))
        found |= {i: title or "Untitled" for i, title in db.execute(query)}
    return found


def _check_design(db: Session, database: CustomDatabase) -> None:
    ids = [p["id"] for p in database.properties]
    names = [p["name"].strip().casefold() for p in database.properties]
    names.append(database.title_name.strip().casefold())
    if len(set(ids)) < len(ids) or "title" in ids:
        raise Invalid("Two columns have the same id.")
    if len(set(names)) < len(names):
        raise Invalid("Two columns have the same name.")
    for prop in database.properties:
        options = [o["name"].strip().casefold() for o in prop["options"]]
        if len(set(options)) < len(options):
            raise Invalid(f"“{prop['name']}” has the same choice twice.")
        target = prop.get("target")
        if prop["type"] == "relation" and target != "pages" and target != database.id:
            get(db, target or "")
    if not database.views:
        database.views = [view("Table", "table")]
    by_id = {p["id"]: p for p in database.properties}
    # A view keeps working when a column it used is gone or changed.
    for v in database.views:
        if by_id.get(v["group_by"], {}).get("type") not in ("select", "status"):
            v["group_by"] = None
        if by_id.get(v["date_by"], {}).get("type") != "date":
            v["date_by"] = None
        for part in ("sorts", "filters"):
            v[part] = [s for s in v[part] if s["by"] in by_id or s["by"] == "title"]


def view(name: str, kind: str, **extra: Any) -> dict:
    blank = {"group_by": None, "date_by": None, "sorts": [], "filters": [], "hidden": []}
    return {"id": new_id(), "name": name, "kind": kind, **blank, **extra}


def fitting_views(properties: list[dict]) -> list[dict]:
    views = [view("Table", "table")]
    groups = [p for p in properties if p["type"] in ("status", "select") and p["options"]]
    if group := next((p for p in groups if p["type"] == "status"), groups[0] if groups else None):
        views.append(view("Board", "board", group_by=group["id"]))
    if day := next((p for p in properties if p["type"] == "date"), None):
        views.append(view("Calendar", "calendar", date_by=day["id"]))
    return views


def create(db: Session, values: dict[str, Any], commit: bool = True) -> CustomDatabase:
    database = CustomDatabase(id=new_id(), **values)
    if not database.views:
        database.views = fitting_views(database.properties)
    _check_design(db, database)
    db.add(database)
    db.flush()
    if commit:
        db.commit()
    return database


def update(
    db: Session, database_id: str, changes: dict[str, Any], lose_values: bool = False
) -> CustomDatabase:
    database = get(db, database_id)
    before = {p["id"]: p for p in database.properties}
    for key, value in changes.items():
        setattr(database, key, value)
    if "views" not in changes:
        database.views = copy.deepcopy(database.views)
    _check_design(db, database)
    if "properties" in changes:
        # A copy, because SQLAlchemy doesn't see changes made inside of a stored list.
        properties = copy.deepcopy(database.properties)
        changed = [
            (before[p["id"]], p)
            for p in properties
            if p["id"] in before and before[p["id"]]["type"] != p["type"]
        ]
        rows = records(db, database_id)
        _convert(db, rows, changed, lose_values)
        database.properties = properties
        for record in rows:
            _index(db, database, record)
    db.commit()
    return database


def _convert(db: Session, rows, changed: list[tuple[dict, dict]], lose: bool) -> None:
    """Carries values over to a column's new type."""
    if not changed:
        return
    lost = 0
    new = {r.id: dict(r.values) for r in rows}
    for old, prop in changed:
        # Links are only known by title while the column was one.
        linked = {}
        if old["type"] == "relation":
            ids = {i for r in rows for i in r.values.get(old["id"]) or []}
            for model in (Page, DatabaseRecord):
                query = select(model.id, model.title).where(model.id.in_(ids))
                linked |= dict(db.execute(query).all())
        texts = {r.id: as_text(old, r.values.get(old["id"]), linked) for r in rows}
        if prop["type"] in CHOICES:
            _add_options(prop, [t for t in texts.values() if t])
        for row_id, text in texts.items():
            try:
                value = from_text(prop, text)
            except Invalid:
                value, lost = None, lost + 1
            new[row_id][prop["id"]] = value
    if lost and not lose:
        what = "1 value doesn't fit" if lost == 1 else f"{lost} values don't fit"
        raise Conflict(f"{what} the new type and would be lost.", {"lost": lost})
    for record in rows:
        record.values = {k: v for k, v in new[record.id].items() if v is not None}


def _add_options(prop: dict, texts: list[str]) -> None:
    several = prop["type"] == "multi_select"
    options = list(prop["options"])
    known = {o["name"].casefold() for o in options}
    for text in texts:
        for name in re.split(r"\s*[,;]\s*", text) if several else [text]:
            name = name.strip()
            if name and len(name) <= 100 and name.casefold() not in known and len(options) < 100:
                known.add(name.casefold())
                options.append(option(name, len(options)))
    prop["options"] = options


def delete(db: Session, database_id: str) -> None:
    database = get(db, database_id)
    for record in records(db, database_id):
        search.remove(db, KIND, record.id)
    database.deleted_at = utcnow()
    db.commit()


def restore(db: Session, database_id: str) -> None:
    database = db.get(CustomDatabase, database_id)
    if database is None:
        raise NotFound("This database doesn't exist.")
    database.deleted_at = None
    for record in records(db, database_id):
        _index(db, database, record)
    db.commit()


# --- Records -----------------------------------------------------------------


def get_record(db: Session, record_id: str) -> DatabaseRecord:
    record = db.get(DatabaseRecord, record_id)
    if record is None or record.deleted_at:
        raise NotFound("This record doesn't exist or was deleted.")
    get(db, record.database_id)
    return record


def _index(db: Session, database: CustomDatabase, record: DatabaseRecord) -> None:
    lines = [f"{database.name}"]
    for prop in database.properties:
        if text := as_text(prop, shown(prop, record.values.get(prop["id"]))):
            lines.append(f"{prop['name']}: {text}")
    body = "\n".join(lines)
    db.flush()
    if search.entry(db, KIND, record.id) != (record.title, body):
        search.index(db, KIND, record.id, record.title, body)


def _set(database: CustomDatabase, record: DatabaseRecord, values: dict[str, Any]) -> None:
    by_id = {p["id"]: p for p in database.properties}
    new = dict(record.values or {})
    for key, value in values.items():
        if key not in by_id:
            raise Invalid("This column doesn't exist any more.")
        new[key] = check(by_id[key], value)
    record.values = {k: v for k, v in new.items() if v is not None}


def add(
    db: Session, database: CustomDatabase, title: str, values: dict[str, Any], position: int
) -> DatabaseRecord:
    record = DatabaseRecord(
        id=new_id(), database_id=database.id, title=title.strip()[:500], position=position
    )
    _set(database, record, values)
    db.add(record)
    _index(db, database, record)
    return record


def create_record(db: Session, database_id: str, title: str, values: dict) -> DatabaseRecord:
    database = get(db, database_id)
    here = DatabaseRecord.database_id == database_id
    count, last = db.execute(
        select(func.count(), func.max(DatabaseRecord.position)).where(here)
    ).one()
    if count >= MOST_RECORDS:
        raise Invalid(f"A database holds at most {MOST_RECORDS:,} records.")
    record = add(db, database, title, values, (last or 0) + 1)
    # Its title is often still to come, so the history names the database.
    causes.happened(db, "record_added", record.id, f"in {database.name}")
    db.commit()
    return record


def update_record(db: Session, record_id: str, changes: dict[str, Any]) -> DatabaseRecord:
    record = get_record(db, record_id)
    database = get(db, record.database_id)
    if changes.get("title") is not None:
        record.title = changes["title"].strip()
    if changes.get("values"):
        _set(database, record, changes["values"])
    if (before := changes.get("before_id")) is not None and before != record.id:
        others = [r for r in records(db, database.id) if r.id != record.id]
        at = next((n for n, r in enumerate(others) if r.id == before), len(others))
        for n, row in enumerate([*others[:at], record, *others[at:]]):
            if row.position != n:
                row.position = n
    _index(db, database, record)
    db.commit()
    return record


def delete_record(db: Session, record_id: str) -> None:
    record = get_record(db, record_id)
    record.deleted_at = utcnow()
    search.remove(db, KIND, record.id)
    db.commit()


def restore_record(db: Session, record_id: str) -> None:
    record = db.get(DatabaseRecord, record_id)
    if record is None:
        raise NotFound("This record doesn't exist.")
    database = get(db, record.database_id)
    record.deleted_at = None
    _index(db, database, record)
    db.commit()

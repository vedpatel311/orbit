"""Databases from and to CSV files."""

import csv
import io
import re
from datetime import date
from pathlib import PurePath

from sqlalchemy.orm import Session

from app.core.db import new_id
from app.core.errors import Invalid
from app.models import CustomDatabase
from app.services import databases
from app.services.databases import CHOICES, EMAIL, NO, YES

MOST_BYTES = 10 * 1024 * 1024
MOST_COLUMNS = 60
# A spreadsheet runs a cell that starts like this as a formula.
FORMULA = ("=", "+", "-", "@", "\t", "\r")


def export(db: Session, database: CustomDatabase) -> str:
    found = databases.describe(db, database)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([_safe(database.title_name), *(_safe(p["name"]) for p in database.properties)])
    for record in found["records"]:
        row = [_safe(record["title"])]
        for prop in database.properties:
            text = databases.as_text(prop, record["values"].get(prop["id"]), found["linked"])
            row.append(text if prop["type"] == "number" else _safe(text))
        writer.writerow(row)
    return out.getvalue()


def _safe(text: str) -> str:
    return f"'{text}" if text.startswith(FORMULA) else text


def _plain(text: str) -> str:
    text = text.strip()
    return text[1:] if text[:1] == "'" and text[1:].startswith(FORMULA) else text


def read(data: bytes) -> list[list[str]]:
    if len(data) > MOST_BYTES:
        raise Invalid("This file is too large. A CSV file can have up to 10 MB.")
    for encoding in ("utf-8-sig", "utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "cp1252"):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise Invalid("Orbit can't read the text in this file.")
    if "\0" in text:
        raise Invalid("This doesn't look like a CSV file.")
    first = text.split("\n", 1)[0]
    delimiter = max(",;\t|", key=first.count)
    try:
        rows = list(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter))
    except csv.Error as e:
        raise Invalid("Orbit can't read this file as CSV.") from e
    rows = [[_plain(cell) for cell in row] for row in rows if any(cell.strip() for cell in row)]
    if not rows:
        raise Invalid("This file is empty.")
    return rows


def load(db: Session, filename: str, data: bytes) -> CustomDatabase:
    head, *rows = read(data)
    if len(head) > MOST_COLUMNS or len(rows) > databases.MOST_RECORDS:
        raise Invalid(
            f"A database holds at most {databases.MOST_RECORDS:,} records and "
            f"{MOST_COLUMNS} columns."
        )
    names = _names(head)
    columns = [[row[n] if n < len(row) else "" for row in rows] for n in range(len(names))]
    wanted = ("name", "title")
    main = next((n for n, name in enumerate(names) if name.casefold() in wanted), 0)
    properties, readers = [], []
    for n, name in enumerate(names):
        if n == main:
            continue
        prop, texts = _column(name, columns[n])
        properties.append(prop)
        readers.append((prop, texts))
    database = databases.create(
        db,
        {
            "name": PurePath(filename).stem[:200] or "Imported",
            "title_name": names[main],
            "properties": properties,
            "views": [],
        },
        commit=False,
    )
    for n, title in enumerate(columns[main]):
        values = {p["id"]: databases.from_text(p, texts[n]) for p, texts in readers}
        databases.add(db, database, title, values, n)
    db.commit()
    return database


def _names(head: list[str]) -> list[str]:
    names: list[str] = []
    for n, raw in enumerate(head, 1):
        name = base = " ".join(raw.split())[:90] or f"Column {n}"
        extra = 2
        while name.casefold() in (other.casefold() for other in names):
            name, extra = f"{base} {extra}", extra + 1
        names.append(name)
    return names


def _column(name: str, texts: list[str]) -> tuple[dict, list[str]]:
    """The type that every value in the column fits, and the values as we read them."""
    prop = {"id": new_id(), "name": name, "type": "text", "options": [], "target": None}
    filled = [t for t in texts if t]
    if not filled:
        return prop, texts
    folded = {t.casefold() for t in filled}
    if folded <= set(YES + NO) and len(folded) > 1:
        return prop | {"type": "checkbox"}, texts
    # A leading zero means a code or a phone number, not a quantity.
    if not any(re.match(r"[-+]?0\d", t) for t in filled) and _all_fit("number", filled):
        return prop | {"type": "number"}, texts
    if (days := _dates(filled)) is not None:
        return prop | {"type": "date"}, [days.get(t, "") for t in texts]
    if all(re.match(r"https?://\S+$", t, re.I) for t in filled):
        return prop | {"type": "url"}, texts
    if all(EMAIL.fullmatch(t) for t in filled):
        return prop | {"type": "email"}, texts
    if len(folded) <= min(12, len(filled) // 2) and all(len(t) <= 40 for t in filled):
        kind = "status" if name.casefold() in ("status", "state", "stage") else "select"
        prop["type"] = kind
        assert kind in CHOICES
        databases._add_options(prop, filled)
    return prop, texts


def _all_fit(kind: str, texts: list[str]) -> bool:
    prop = {"name": "", "type": kind, "options": []}
    try:
        for text in texts:
            databases.from_text(prop, text)
    except Invalid:
        return False
    return True


def _dates(texts: list[str]) -> dict[str, str] | None:
    """ISO dates by what was written. 03/04/2025 is only read if the column settles the order."""
    found = {}
    parts = [re.fullmatch(r"(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[T ].*)?", t) for t in texts]
    if not all(parts):
        return None
    numbers = [tuple(map(int, p.groups())) for p in parts]
    if all(a > 31 for a, _, _ in numbers):
        order = (0, 1, 2)
    elif all(c > 31 for _, _, c in numbers):
        day_first, month_first = (
            any(a > 12 for a, _, _ in numbers),
            any(b > 12 for _, b, _ in numbers),
        )
        dotted = all("." in t for t in texts)
        if day_first == month_first and not dotted:
            return None
        order = (2, 1, 0) if day_first or dotted else (2, 0, 1)
    else:
        return None
    for text, triple in zip(texts, numbers, strict=True):
        try:
            found[text] = date(*(triple[i] for i in order)).isoformat()
        except ValueError:
            return None
    return found

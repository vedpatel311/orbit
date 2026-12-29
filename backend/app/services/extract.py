"""Gets readable text out of a stored file. Nothing in a file is ever run or followed."""

import csv
import io
import logging
from pathlib import Path

from pypdf import PdfReader

from app.core.errors import Invalid

log = logging.getLogger("orbit")

MAX_CHARS = 60_000
MAX_PDF_PAGES = 200
MAX_TEXT_BYTES = 5_000_000
CSV_ROWS = 50
CSV_COLUMNS = 12


def text_of(path: Path, mime: str) -> str:
    """The text in the file, or nothing for kinds that hold none Orbit can read."""
    if mime == "application/pdf":
        return _pdf(path)
    if mime == "text/csv":
        return _csv(_decode(path))
    if mime.startswith("text/") or mime == "application/json":
        return _decode(path)[:MAX_CHARS]
    return ""


def _decode(path: Path) -> str:
    with path.open("rb") as file:
        return file.read(MAX_TEXT_BYTES).decode("utf-8-sig", errors="replace")


def _pdf(path: Path) -> str:
    try:
        reader = PdfReader(path)
        if reader.is_encrypted and not reader.decrypt(""):
            raise Invalid("This PDF is locked with a password, so Orbit can't read it.")
        found, size = [], 0
        for page in reader.pages[:MAX_PDF_PAGES]:
            found.append(page.extract_text() or "")
            size += len(found[-1])
            if size > MAX_CHARS:
                break
    except Invalid:
        raise
    except Exception:
        # Broken files fail in many ways inside the reader.
        log.info("A PDF could not be read", exc_info=True)
        raise Invalid("Orbit couldn't read this PDF. It may be damaged.") from None
    text = "\n\n".join(found).strip()[:MAX_CHARS]
    if not text:
        raise Invalid("This PDF holds pictures of pages and no text, so Orbit can't read it.")
    return text


def _csv(source: str) -> str:
    """A Markdown table of the first rows."""
    try:
        dialect = csv.Sniffer().sniff(source[:4000], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = []
    count = 0
    try:
        for row in csv.reader(io.StringIO(source, newline=""), dialect):
            if any(cell.strip() for cell in row):
                count += 1
                if len(rows) <= CSV_ROWS:
                    rows.append([_cell(c) for c in row[:CSV_COLUMNS]])
    except csv.Error:
        raise Invalid("Orbit couldn't read this table. It may be damaged.") from None
    if not rows:
        raise Invalid("This table is empty.")
    width = max(map(len, rows))
    lines = ["| " + " | ".join(r + [""] * (width - len(r))) + " |" for r in rows]
    lines.insert(1, "|" + " --- |" * width)
    more = f"\n\nThe first {CSV_ROWS} of {count - 1} rows." if count - 1 > CSV_ROWS else ""
    return "\n".join(lines) + more


def _cell(value: str) -> str:
    return " ".join(value.split()).replace("|", "\\|")[:200]

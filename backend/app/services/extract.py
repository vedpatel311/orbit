"""Gets readable text out of a stored file. Nothing in a file is ever run or followed."""

import csv
import io
import logging
import re
import zipfile
from pathlib import Path
from xml.etree.ElementTree import Element, ParseError

from defusedxml import DefusedXmlException
from defusedxml.ElementTree import fromstring
from pypdf import PdfReader

from app.core.errors import Invalid

log = logging.getLogger("orbit")

MAX_CHARS = 60_000
MAX_PDF_PAGES = 200
MAX_TEXT_BYTES = 5_000_000
CSV_ROWS = 50
CSV_COLUMNS = 12
# A small archive can unpack to something huge.
MAX_PART = 30_000_000
OFFICE = "application/vnd.openxmlformats-officedocument."


def has_text(mime: str) -> bool:
    return mime in ("application/pdf", "application/json") or mime.startswith(("text/", OFFICE))


def text_of(path: Path, mime: str) -> str:
    """The text in the file, or nothing for kinds that hold none Orbit can read."""
    if mime == "application/pdf":
        return _pdf(path)
    if mime == "text/csv":
        return _csv(_decode(path))
    if mime.startswith("text/") or mime == "application/json":
        return _decode(path)[:MAX_CHARS]
    if mime.startswith(OFFICE):
        return _office(path, mime)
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


def _office(path: Path, mime: str) -> str:
    """Word, Excel and PowerPoint files are zipped XML."""
    try:
        with zipfile.ZipFile(path) as archive:
            if "word" in mime:
                text = _paragraphs(_part(archive, "word/document.xml"))
            elif "sheet" in mime:
                text = _sheets(archive)
            else:
                slides = [n for n in archive.namelist() if re.fullmatch(r"ppt/slides/s\w+\.xml", n)]
                slides.sort(key=lambda n: int(re.sub(r"\D", "", n) or 0))
                text = "\n\n".join(_paragraphs(_part(archive, n)) for n in slides)
    except (
        zipfile.BadZipFile,
        ParseError,
        DefusedXmlException,
        KeyError,
        ValueError,
        IndexError,
        NotImplementedError,
        RuntimeError,
    ):
        log.info("An Office file could not be read", exc_info=True)
        raise Invalid("Orbit couldn't read this file. It may be damaged or locked.") from None
    if not text.strip():
        raise Invalid("There is no text in this file.")
    return text.strip()[:MAX_CHARS]


def _part(archive: zipfile.ZipFile, name: str) -> Element:
    with archive.open(name) as file:
        data = file.read(MAX_PART + 1)
    if len(data) > MAX_PART:
        raise ValueError("Too large")
    # Office never writes a DOCTYPE; one could make the parser expand it without end.
    return fromstring(data, forbid_dtd=True)


def _tag(node: Element) -> str:
    return node.tag.rpartition("}")[2]


def _paragraphs(root: Element) -> str:
    lines = []
    for paragraph in (n for n in root.iter() if _tag(n) == "p"):
        parts = []
        for node in paragraph.iter():
            if _tag(node) == "t":
                parts.append(node.text or "")
            elif _tag(node) in ("tab", "br"):
                parts.append(" ")
        if line := "".join(parts).strip():
            lines.append(line)
    return "\n".join(lines)


def _sheets(archive: zipfile.ZipFile) -> str:
    names = archive.namelist()
    shared = []
    if "xl/sharedStrings.xml" in names:
        for item in _part(archive, "xl/sharedStrings.xml"):
            shared.append("".join(n.text or "" for n in item.iter() if _tag(n) == "t"))
    sheets = sorted(
        (n for n in names if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n)),
        key=lambda n: int(re.sub(r"\D", "", n)),
    )
    lines, size = [], 0
    for sheet in sheets:
        for row in (n for n in _part(archive, sheet).iter() if _tag(n) == "row"):
            cells = []
            for cell in row:
                value = "".join(n.text or "" for n in cell.iter() if _tag(n) in ("v", "t"))
                cells.append(shared[int(value)] if cell.get("t") == "s" and value else value)
            if any(c.strip() for c in cells):
                lines.append("\t".join(cells))
                size += len(lines[-1])
                if size > MAX_CHARS:
                    return "\n".join(lines)
        lines.append("")
    return "\n".join(lines)

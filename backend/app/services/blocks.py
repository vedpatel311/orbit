"""Editor block documents: plain text, links, sanitising, and Markdown both ways.

Documents use BlockNote's JSON: a list of blocks with `type`, `props`, `content`
(inline items, or table rows) and nested `children`.
"""

import re
from collections.abc import Iterator
from typing import Any
from urllib.parse import urlsplit

from markdown_it import MarkdownIt
from markdown_it.tree import SyntaxTreeNode

from app.core.db import new_id
from app.core.errors import Invalid

Block = dict[str, Any]
MAX_BLOCKS = 20_000
MAX_DEPTH = 40
SAFE_SCHEMES = {"http", "https", "mailto", "tel", ""}
PAGE_HREF = re.compile(r"^(?:https?://(?:localhost|127\.0\.0\.1):\d+)?/pages/([0-9a-f]{32})$")


def walk(blocks: list[Block], depth: int = 0) -> Iterator[tuple[Block, int]]:
    for block in blocks:
        yield block, depth
        yield from walk(block.get("children") or [], depth + 1)


def safe_url(url: str) -> bool:
    # Browsers ignore control characters and whitespace inside a scheme.
    cleaned = re.sub(r"[\x00-\x20\x7f]", "", url)
    try:
        return urlsplit(cleaned).scheme.lower() in SAFE_SCHEMES
    except ValueError:
        return False


def _cells(block: Block) -> list[list[list[dict]]]:
    content = block.get("content")
    if not isinstance(content, dict):
        return []
    rows = []
    for row in content.get("rows") or []:
        cells = []
        for cell in row.get("cells") or []:
            inline = cell.get("content") if isinstance(cell, dict) else cell
            cells.append(inline if isinstance(inline, list) else [])
        rows.append(cells)
    return rows


def _inline_items(block: Block) -> Iterator[dict]:
    content = block.get("content")
    if isinstance(content, list):
        yield from content
    for row in _cells(block):
        for cell in row:
            yield from cell


def validate(blocks: Any) -> list[Block]:
    """Check the shape and neutralise unsafe URLs. Unknown block types are kept."""
    if not isinstance(blocks, list):
        raise Invalid("Page content must be a list of blocks.")
    count = 0

    def visit(items: list, depth: int) -> None:
        nonlocal count
        if depth > MAX_DEPTH:
            raise Invalid("Page content is nested too deeply.")
        for block in items:
            count += 1
            if count > MAX_BLOCKS:
                raise Invalid("This page has too many blocks.")
            if not isinstance(block, dict) or not isinstance(block.get("type"), str):
                raise Invalid("Page content contains a malformed block.")
            props = block.get("props")
            if isinstance(props, dict) and isinstance(props.get("url"), str):
                url = props["url"]
                if not safe_url(url) and not url.startswith("data:image/"):
                    props["url"] = ""
            for item in _inline_items(block):
                if not isinstance(item, dict):
                    raise Invalid("Page content contains malformed text.")
                if item.get("type") == "link" and not safe_url(str(item.get("href", ""))):
                    item["href"] = ""
            children = block.get("children") or []
            if not isinstance(children, list):
                raise Invalid("Page content contains a malformed block.")
            visit(children, depth + 1)

    visit(blocks, 0)
    return blocks


def inline_text(items: list[dict]) -> str:
    parts = []
    for item in items:
        kind = item.get("type")
        if kind == "text":
            parts.append(item.get("text", ""))
        elif kind == "link":
            parts.append(inline_text(item.get("content") or []))
        elif kind == "pageMention":
            parts.append((item.get("props") or {}).get("title", ""))
    return "".join(parts)


def to_plain_text(blocks: list[Block]) -> str:
    lines = []
    for block, _ in walk(blocks):
        content = block.get("content")
        if isinstance(content, list):
            lines.append(inline_text(content))
        elif isinstance(content, dict):
            lines += ["\t".join(inline_text(c) for c in row) for row in _cells(block)]
        else:
            props = block.get("props") or {}
            lines.append(props.get("caption") or props.get("name") or "")
    return "\n".join(line for line in lines if line.strip())


def linked_page_ids(blocks: list[Block]) -> set[str]:
    found = set()
    for block, _ in walk(blocks):
        for item in _inline_items(block):
            if item.get("type") == "pageMention":
                found.add((item.get("props") or {}).get("pageId", ""))
            elif item.get("type") == "link" and (m := PAGE_HREF.match(item.get("href", ""))):
                found.add(m[1])
    return found - {""}


# --- Export -----------------------------------------------------------------


def _inline_md(items: list[dict]) -> str:
    out = []
    for item in items:
        kind = item.get("type")
        if kind == "link":
            out.append(f"[{_inline_md(item.get('content') or [])}]({item.get('href', '')})")
        elif kind == "pageMention":
            props = item.get("props") or {}
            title = re.sub(r"([\[\]\\])", r"\\\1", props.get("title") or "Untitled")
            out.append(f"[{title}](/pages/{props.get('pageId', '')})")
        elif kind == "text":
            out.append(_styled_md(item.get("text", ""), item.get("styles") or {}))
    return "".join(out)


def _styled_md(text: str, styles: dict) -> str:
    if not text.strip():
        return text
    if styles.get("code"):
        fence = "``" if "`" in text else "`"
        pad = " " if "`" in text else ""
        return f"{fence}{pad}{text}{pad}{fence}"
    text = re.sub(r"([\\`*_\[\]<>~])", r"\\\1", text)
    # Markers must touch the text, so keep surrounding spaces outside them.
    core = text.strip()
    lead, trail = text[: len(text) - len(text.lstrip())], text[len(text.rstrip()) :]
    for style, mark in (("bold", "**"), ("italic", "*"), ("strike", "~~")):
        if styles.get(style):
            core = f"{mark}{core}{mark}"
    return f"{lead}{core}{trail}"


def _escape_line_start(text: str) -> str:
    text = re.sub(r"^(\s*)([#+\-=]|\d+[.)])(?=\s|$)", _escape_marker, text, flags=re.M)
    return text


def _escape_marker(match: re.Match) -> str:
    marker = match[2]
    if marker[0].isdigit():
        return f"{match[1]}{marker[:-1]}\\{marker[-1]}"
    return f"{match[1]}\\{marker}"


LIST_TYPES = {"bulletListItem", "numberedListItem", "checkListItem", "toggleListItem"}


def to_markdown(blocks: list[Block]) -> str:
    return _blocks_md(blocks).strip() + "\n"


def _blocks_md(blocks: list[Block]) -> str:
    chunks: list[str] = []
    number = 0
    previous = ""
    for block in blocks:
        kind = block["type"]
        number = number + 1 if kind == "numberedListItem" else 0
        text = _block_md(block, number)
        children = _blocks_md(block.get("children") or [])
        if children:
            if kind in LIST_TYPES:
                width = len(f"{number}. ") if kind == "numberedListItem" else 2
                text += "\n" + "\n".join(
                    (" " * width + line) if line else "" for line in children.split("\n")
                )
            else:
                text += "\n\n" + children
        if chunks:
            chunks.append("\n" if kind in LIST_TYPES and kind == previous else "\n\n")
        chunks.append(text)
        previous = kind
    return "".join(chunks)


def _block_md(block: Block, number: int) -> str:
    kind, props = block["type"], block.get("props") or {}
    content = block.get("content")
    if kind == "table":
        rows = [
            [_inline_md(c).replace("|", "\\|").replace("\n", " ") for c in row]
            for row in _cells(block)
        ]
        if not rows:
            return ""
        width = max(len(r) for r in rows)
        rows = [r + [""] * (width - len(r)) for r in rows]
        lines = ["| " + " | ".join(r) + " |" for r in rows]
        lines.insert(1, "|" + " --- |" * width)
        return "\n".join(lines)
    if kind == "codeBlock":
        code = inline_text(content) if isinstance(content, list) else ""
        longest = max((len(m) for m in re.findall(r"`+", code)), default=0)
        fence = "`" * max(3, longest + 1)
        return f"{fence}{props.get('language') or ''}\n{code}\n{fence}"
    if kind == "divider":
        return "---"
    if kind == "image":
        return f"![{props.get('caption') or props.get('name') or ''}]({props.get('url', '')})"
    if kind in ("file", "video", "audio"):
        return f"[{props.get('name') or 'File'}]({props.get('url', '')})"
    text = _inline_md(content) if isinstance(content, list) else ""
    if kind == "heading":
        return "#" * int(props.get("level") or 1) + " " + text.replace("\n", " ")
    text = _escape_line_start(text)
    if kind in ("bulletListItem", "toggleListItem"):
        return "- " + text.replace("\n", "\n  ")
    if kind == "numberedListItem":
        return f"{number}. " + text.replace("\n", "\n   ")
    if kind == "checkListItem":
        return f"- [{'x' if props.get('checked') else ' '}] " + text.replace("\n", "\n  ")
    if kind == "quote":
        return "> " + text.replace("\n", "\n> ")
    if kind == "callout":
        tone = str(props.get("tone") or "note").upper()
        return f"> [!{tone}]\n> " + text.replace("\n", "\n> ")
    return text


# --- Import -----------------------------------------------------------------

_parser = MarkdownIt("commonmark").enable(["table", "strikethrough"])


def make_block(
    kind: str, content: Any = None, props: dict | None = None, children: list[Block] | None = None
) -> Block:
    block = {"id": new_id(), "type": kind, "props": props or {}, "children": children or []}
    if content is not None:
        block["content"] = content
    return block


def text_item(text: str, **styles: bool) -> dict:
    return {"type": "text", "text": text, "styles": styles}


def from_markdown(source: str) -> list[Block]:
    return _convert(SyntaxTreeNode(_parser.parse(source)).children)


def _convert(nodes: list[SyntaxTreeNode]) -> list[Block]:
    blocks: list[Block] = []
    for node in nodes:
        blocks += _convert_node(node)
    return blocks


def _convert_node(node: SyntaxTreeNode) -> list[Block]:
    kind = node.type
    if kind == "heading":
        return [make_block("heading", _inline(node), {"level": int(node.tag[1])})]
    if kind == "paragraph":
        return _paragraph(node)
    if kind in ("bullet_list", "ordered_list"):
        return [_list_item(item, kind == "ordered_list") for item in node.children]
    if kind in ("fence", "code_block"):
        language = (node.info or "").split(" ")[0] or "text"
        return [
            make_block("codeBlock", [text_item(node.content.rstrip("\n"))], {"language": language})
        ]
    if kind == "hr":
        return [make_block("divider")]
    if kind == "blockquote":
        return _quote(node)
    if kind == "table":
        rows = [
            {"cells": [_inline(cell) for cell in row.children]}
            for section in node.children
            for row in section.children
        ]
        return [make_block("table", {"type": "tableContent", "headerRows": 1, "rows": rows})]
    if kind == "html_block":
        # Raw HTML is kept as literal text, never interpreted.
        return [make_block("paragraph", [text_item(node.content.strip())])]
    return _convert(node.children)


def _paragraph(node: SyntaxTreeNode) -> list[Block]:
    inline = node.children[0] if node.children else None
    if inline and len(inline.children) == 1 and inline.children[0].type == "image":
        image = inline.children[0]
        url = str(image.attrs.get("src", ""))
        return [
            make_block(
                "image", None, {"url": url if safe_url(url) else "", "caption": image.content}
            )
        ]
    return [make_block("paragraph", _inline(node))]


def _quote(node: SyntaxTreeNode) -> list[Block]:
    items: list[dict] = []
    rest: list[Block] = []
    for child in node.children:
        if child.type == "paragraph" and not rest:
            items += ([text_item("\n")] if items else []) + _inline(child)
        else:
            rest += _convert_node(child)
    if items and items[0].get("type") == "text":
        match = re.match(r"\[!(\w+)\]\s*", items[0]["text"])
        if match:
            items[0]["text"] = items[0]["text"][match.end() :]
            items = [i for i in items if i.get("text") != ""]
            if items and items[0].get("text", "").startswith("\n"):
                items[0]["text"] = items[0]["text"][1:]
            return [make_block("callout", _merge(items), {"tone": match[1].lower()}, rest)]
    return [make_block("quote", _merge(items), children=rest)]


def _list_item(node: SyntaxTreeNode, ordered: bool) -> Block:
    children = list(node.children)
    content: list[dict] = []
    if children and children[0].type == "paragraph":
        content = _inline(children.pop(0))
    nested = _convert(children)
    if not ordered and content and content[0].get("type") == "text":
        match = re.match(r"\[([ xX])\](?: |$)", content[0]["text"])
        if match:
            content[0]["text"] = content[0]["text"][match.end() :]
            content = [i for i in content if i.get("text") != ""]
            return make_block("checkListItem", content, {"checked": match[1] != " "}, nested)
    return make_block("numberedListItem" if ordered else "bulletListItem", content, None, nested)


def _inline(node: SyntaxTreeNode) -> list[dict]:
    items: list[dict] = []

    def visit(current: SyntaxTreeNode, styles: dict) -> None:
        for child in current.children:
            kind = child.type
            if kind == "text":
                items.append(text_item(child.content, **styles))
            elif kind == "code_inline":
                items.append(text_item(child.content, **styles, code=True))
            elif kind in ("softbreak", "hardbreak"):
                items.append(text_item(" " if kind == "softbreak" else "\n", **styles))
            elif kind == "strong":
                visit(child, {**styles, "bold": True})
            elif kind == "em":
                visit(child, {**styles, "italic": True})
            elif kind == "s":
                visit(child, {**styles, "strike": True})
            elif kind in ("link", "image"):
                href = str(child.attrs.get("href") or child.attrs.get("src") or "")
                label = (
                    child.content
                    if kind == "image"
                    else "".join(
                        n.content for n in child.walk() if n.type in ("text", "code_inline")
                    )
                )
                if not safe_url(href):
                    items.append(text_item(label, **styles))
                else:
                    items.append(
                        {
                            "type": "link",
                            "href": href,
                            "content": [text_item(label or href, **styles)],
                        }
                    )
            elif kind == "html_inline":
                items.append(text_item(child.content, **styles))
            else:
                visit(child, styles)

    visit(node, {})
    return _merge(items)


def _merge(items: list[dict]) -> list[dict]:
    merged: list[dict] = []
    for item in items:
        last = merged[-1] if merged else None
        if last and item["type"] == "text" == last["type"] and item["styles"] == last["styles"]:
            last["text"] += item["text"]
        else:
            merged.append(item)
    return [i for i in merged if i["type"] != "text" or i["text"]]

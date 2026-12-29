from app.services import blocks

SAMPLE = """\
## Plan

Some **bold**, *italic*, ~~old~~ and `code` with a [link](https://example.com).

- one
  - nested
- two

1. first
2. second

- [x] done
- [ ] open

> quoted

> [!WARNING]
> Careful

```python
print("hi")
```

| A | B |
| --- | --- |
| 1 | x\\|y |

---

Last line
"""


def test_markdown_round_trip_is_stable():
    once = blocks.to_markdown(blocks.from_markdown(SAMPLE))
    assert once == SAMPLE
    assert blocks.to_markdown(blocks.from_markdown(once)) == once


def test_import_structure():
    parsed = blocks.from_markdown(SAMPLE)
    kinds = [b["type"] for b in parsed]
    assert kinds == [
        "heading",
        "paragraph",
        "bulletListItem",
        "bulletListItem",
        "numberedListItem",
        "numberedListItem",
        "checkListItem",
        "checkListItem",
        "quote",
        "callout",
        "codeBlock",
        "table",
        "divider",
        "paragraph",
    ]
    assert parsed[2]["children"][0]["type"] == "bulletListItem"
    assert parsed[6]["props"]["checked"] is True
    assert parsed[9]["props"]["tone"] == "warning"


def test_literal_characters_survive_export():
    text = "1. not a list * or _this_ [x] # no"
    block = blocks.make_block("paragraph", [blocks.text_item(text)])
    back = blocks.from_markdown(blocks.to_markdown([block]))
    assert blocks.to_plain_text(back) == text
    assert back[0]["type"] == "paragraph"


def test_html_and_scripts_in_markdown_stay_text():
    parsed = blocks.from_markdown("<script>x</script>\n\n[a](javascript:alert(1))")
    assert blocks.to_plain_text(parsed).startswith("<script>x</script>")
    assert not any(i.get("type") == "link" for b in parsed for i in b["content"])


def test_plain_text_covers_tables_children_and_mentions():
    table = {
        "type": "tableContent",
        "rows": [
            {
                "cells": [
                    {"type": "tableCell", "content": [blocks.text_item("cell")]},
                    [blocks.text_item("old")],
                ]
            }
        ],
    }
    mention = {"type": "pageMention", "props": {"pageId": "p", "title": "Linked"}}
    doc = [
        blocks.make_block("table", table),
        blocks.make_block(
            "paragraph",
            [mention],
            children=[blocks.make_block("paragraph", [blocks.text_item("in")])],
        ),
    ]
    assert blocks.to_plain_text(doc) == "cell\told\nLinked\nin"

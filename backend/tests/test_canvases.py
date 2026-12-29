import json

import pytest
from fakes import FakeProvider

C = "/api/v1/canvases"


def card(n, text="", kind="text", x=0, y=0, w=200, h=100, **extra):
    return {"id": f"{n:032x}", "kind": kind, "text": text, "x": x, "y": y, "w": w, "h": h, **extra}


def link(n, a, b, label=""):
    return {"id": f"{n:032x}", "source": f"{a:032x}", "target": f"{b:032x}", "label": label}


@pytest.fixture
def canvas(client):
    made = client.post(C, json={"name": "Trip"}).json()

    def save(cards, links=(), status=200):
        now = client.get(f"{C}/{made['id']}").json()
        body = {"cards": cards, "links": list(links), "version": now["version"]}
        response = client.patch(f"{C}/{made['id']}", json=body)
        assert response.status_code == status, response.text
        return response.json()

    save.id = made["id"]
    save.url = f"{C}/{made['id']}"
    return save


def says(client, *replies):
    fake = FakeProvider(*(json.dumps(r) for r in replies))
    client.app.state.ai.provider_for = lambda _: fake
    return fake


def test_layout_is_kept_and_an_old_window_cannot_overwrite_it(client, canvas, make_page):
    page = make_page("Packing", "Socks and a map")
    cards = [card(1, "Book the ferry", x=-50.5, color="amber"), card(2, kind="page", x=300)]
    cards[1]["page_id"] = page["id"]
    saved = canvas(cards, [link(9, 1, 2, "needs"), link(8, 1, 7), link(6, 1, 1)])
    assert [c["x"] for c in saved["cards"]] == [-50.5, 300]
    assert [k["label"] for k in saved["links"]] == ["needs"]
    assert saved["pages"][page["id"]] == {
        "title": "Packing",
        "icon": None,
        "text": "Socks and a map",
    }
    old = client.patch(canvas.url, json={"cards": [], "version": 1})
    assert old.status_code == 409
    # A page that is gone leaves its card, and the canvas can still be saved.
    client.delete(f"/api/v1/pages/{page['id']}")
    assert client.get(canvas.url).json()["pages"] == {}
    client.delete(f"/api/v1/pages/{page['id']}/permanent")
    canvas(cards)


def test_cards_must_make_sense(canvas):
    canvas([card(1), card(1)], status=422)
    canvas([card(1, kind="page")], status=422)
    canvas([card(1, kind="image", file_id="a" * 32)], status=404)
    canvas([card(1, w=1)], status=422)
    canvas([card(1, x=1e9)], status=422)


def test_search_and_trash(client, canvas):
    canvas([card(1, "Lighthouse at dusk")])

    def found():
        return [h["kind"] for h in client.get("/api/v1/search?q=lighthouse").json()]

    assert found() == ["canvas"]
    client.delete(canvas.url)
    assert found() == [] and client.get(C).json() == []
    item = client.get("/api/v1/trash").json()[0]
    assert (item["kind"], item["title"]) == ("canvas", "Trip")
    client.post(f"/api/v1/trash/canvas/{canvas.id}/restore")
    assert found() == ["canvas"]


def test_cards_become_a_page_by_their_groups(client, canvas, make_page):
    page = make_page("Packing")
    canvas(
        [
            card(1, "Second", x=20, y=560),
            card(2, "**First**\n\n- one\n- two", x=20, y=420),
            card(3, "Food", kind="group", y=400, w=400, h=400),
            card(4, "Loose", y=900),
            card(5, kind="page", page_id=page["id"], x=300, y=900),
        ]
    )
    made = client.post(f"{canvas.url}/page", json={}).json()["page_id"]
    text = client.get(f"/api/v1/pages/{made}").json()
    assert text["title"] == "Trip"
    kinds = [b["type"] for b in text["content"]]
    assert kinds == [
        "paragraph",
        "paragraph",
        "heading",
        "paragraph",
        "bulletListItem",
        "bulletListItem",
        "paragraph",
    ]
    assert text["content"][1]["content"][0]["type"] == "pageMention"


def sorted_into(**groups):
    named = [{"name": name, "cards": numbers} for name, numbers in groups.items()]
    return {"subjects": [], "groups": named}


def test_groups_use_each_card_once(client, canvas):
    canvas([card(n, f"Card {n}", y=n * 100) for n in range(1, 5)])
    says(
        client,
        sorted_into(A=[1, 2, 9], B=[2, 3]),
    )
    groups = client.post(f"{canvas.url}/help/groups", json={}).json()
    assert groups == [
        {"name": "A", "cards": [f"{1:032x}", f"{2:032x}"]},
        {"name": "B", "cards": [f"{3:032x}"]},
    ]


def test_connections_are_new_and_between_two_cards(client, canvas):
    canvas([card(n, f"Card {n}", y=n * 100) for n in range(1, 4)], [link(9, 2, 1)])
    pair = {"first": 1, "second": 2, "how": "needs"}
    says(
        client,
        {
            "pairs": [
                pair,
                pair | {"second": 1},
                pair | {"second": 3},
                pair | {"first": 3, "second": 1},
                pair | {"second": 8},
            ]
        },
    )
    found = client.post(f"{canvas.url}/help/connections", json={}).json()
    assert found == [{"source": f"{1:032x}", "target": f"{3:032x}", "label": "needs"}]


def test_concepts_must_be_in_the_card(client, canvas):
    canvas([card(1, "Spaced repetition beats rereading")])
    says(
        client,
        {
            "concepts": [
                {"card": 1, "concept": "Spaced repetition"},
                {"card": 1, "concept": "Quantum gravity"},
            ]
        },
    )
    found = client.post(f"{canvas.url}/help/concepts", json={}).json()
    assert found == [{"text": "Spaced repetition", "parent": f"{1:032x}"}]


def test_mind_map_drops_what_the_page_does_not_say(client, make_page):
    text = (
        "The garden needs water in summer. Tomatoes need stakes, and beans climb on strings. " * 2
    )
    page = make_page("Garden", text)
    says(
        client,
        {
            "branches": [
                {"topic": "Water", "points": ["water in summer", "buy a drone"]},
                {"topic": "Rockets", "points": ["launch on Friday"]},
            ]
        },
    )
    found = client.post(f"{C}/help/mind-map", json={"page_id": page["id"]}).json()
    assert found == {
        "title": "Garden",
        "branches": [{"text": "Water", "children": ["water in summer"]}],
    }


def test_the_model_orders_a_page_but_keeps_every_word(client, canvas):
    canvas([card(n, w, y=n * 100) for n, w in enumerate(("Alpha", "Beta", "Gamma", "One"))])
    says(client, sorted_into(Letters=[3, 1], Numbers=[4]))
    made = client.post(f"{canvas.url}/help/page", json={}).json()["page_id"]
    page = client.get(f"/api/v1/pages/{made}").json()
    words = [b["content"][0]["text"] for b in page["content"]]
    assert page["title"] == "Trip"
    assert words == ["Letters", "Gamma", "Alpha", "Numbers", "One", "More", "Beta"]


def test_help_needs_something_to_read(client, canvas):
    canvas([card(1, "Only one"), card(2)])
    says(client)
    for what in ("groups", "connections", "page"):
        response = client.post(f"{canvas.url}/help/{what}", json={})
        assert response.status_code == 422, what

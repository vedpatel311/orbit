import json

import pytest
from fakes import FakeEmbedder, FakeProvider

PAGES = "/api/v1/pages"


@pytest.fixture
def ai(client):
    runtime = client.app.state.ai
    runtime.embedder = runtime.index.embedder = FakeEmbedder()
    return runtime


def index_all(ai):
    while ai.index_step():
        pass


def look(client, page):
    response = client.get(f"{PAGES}/{page['id']}/connections")
    assert response.status_code == 200, response.text
    return response.json()


def names(items):
    return [i.get("title") or i["name"] for i in items]


@pytest.fixture
def trio(ai, make_page):
    made = (
        make_page("Rent", "The monthly budget for rent and heating"),
        make_page("Savings", "How the monthly savings grow with less heating"),
        make_page("Frogs", "Amphibians living beside ponds eat small insects"),
    )
    index_all(ai)
    return made


def test_related_pages_come_with_a_reason_and_can_be_accepted_or_turned_down(client, trio):
    rent, savings, frogs = trio
    found = look(client, rent)["related"]
    assert names(found) == ["Savings"]
    assert "budget" in found[0]["here"] and "savings" in found[0]["there"]

    client.put(f"{PAGES}/{rent['id']}/connections/{savings['id']}")
    for page, other in ((rent, "Savings"), (savings, "Rent")):
        assert names(look(client, page)["connected"]) == [other]
        assert look(client, page)["related"] == []
    client.delete(f"{PAGES}/{savings['id']}/connections/{rent['id']}")

    body = {"kind": "page", "value": savings["id"]}
    client.post(f"{PAGES}/{rent['id']}/dismissals", json=body)
    assert look(client, rent)["related"] == look(client, savings)["related"] == []
    client.post(f"{PAGES}/{rent['id']}/dismissals", json=body | {"dismissed": False})
    assert names(look(client, savings)["related"]) == ["Rent"]


def test_pages_that_are_linked_or_in_the_trash_are_not_suggested(client, ai, trio, make_page):
    rent, savings, _ = trio
    make_page("Child", "The monthly budget for rent and heating", parent_id=rent["id"])
    index_all(ai)
    assert names(look(client, rent)["related"]) == ["Savings"]
    client.delete(f"{PAGES}/{savings['id']}")
    index_all(ai)
    assert look(client, rent)["related"] == []


def test_suggestions_can_be_turned_off(client, trio):
    client.patch("/api/v1/ai/settings", json={"suggest_connections": False})
    assert look(client, trio[0])["related"] == []


def test_tags_are_kept_found_by_search_and_removed_with_the_page(client, make_page):
    page = make_page("Lease", "Two years")
    url = f"{PAGES}/{page['id']}"
    assert client.put(f"{url}/tags", json={"tags": ["Flat", " #flat ", "money"]}).json() == [
        "flat",
        "money",
    ]
    hits = client.get("/api/v1/search", params={"q": "#money"}).json()
    assert [h["entity_id"] for h in hits] == [page["id"]]
    assert look(client, client.post(f"{url}/duplicate").json())["tags"] == ["flat", "money"]
    # An edit keeps the tags findable, and so does a stay in the trash.
    client.put(url, json={"base_version": 1, "title": "New lease"})
    client.delete(url)
    client.post(f"{PAGES}/trash/{page['id']}/restore")
    assert len(client.get("/api/v1/search", params={"q": "#money"}).json()) == 2
    client.delete(url)
    client.delete(f"{PAGES}/trash/{page['id']}")
    assert client.get("/api/v1/tags").json()[0]["count"] == 1


def test_tags_are_suggested_from_similar_pages_and_from_the_text(client, trio):
    rent, savings, frogs = trio
    client.put(f"{PAGES}/{savings['id']}/tags", json={"tags": ["finance"]})
    client.put(f"{PAGES}/{frogs['id']}/tags", json={"tags": ["heating"]})
    found = look(client, rent)["suggested_tags"]
    assert {t["name"]: t["because"] for t in found} == {"heating": [], "finance": ["Savings"]}
    client.post(f"{PAGES}/{rent['id']}/dismissals", json={"kind": "tag", "value": "Finance"})
    assert names(look(client, rent)["suggested_tags"]) == ["heating"]


def test_the_model_proposes_tags_only_when_asked_and_nothing_is_saved(client, ai, trio):
    rent, savings, _ = trio
    client.put(f"{PAGES}/{savings['id']}/tags", json={"tags": ["Finance"]})
    ai.provider_for = lambda s: FakeProvider(json.dumps({"tags": ["finance", "#Home  Life", ""]}))
    ideas = client.post(f"{PAGES}/{rent['id']}/tag-ideas").json()
    assert ideas == ["Finance", "home-life"]
    assert look(client, rent)["tags"] == []


def test_the_graph_keeps_what_was_made_apart_from_what_is_suggested(client, ai, trio, make_page):
    rent, savings, frogs = trio
    child = make_page("Ponds", "Digging a garden hole and lining it well", parent_id=frogs["id"])
    project = client.post("/api/v1/projects", json={"name": "Flat"}).json()
    client.put(f"/api/v1/projects/{project['id']}/pages", json={"page_ids": [rent["id"]]})
    client.put(f"{PAGES}/{rent['id']}/tags", json={"tags": ["home"]})
    index_all(ai)

    def edges():
        graph = client.get("/api/v1/graph").json()
        titles = {n["id"]: n["title"] for n in graph["nodes"]}
        found = {frozenset((titles[e["source"]], titles[e["target"]])): e for e in graph["edges"]}
        return {tuple(sorted(pair)): e["kind"] for pair, e in found.items()}

    made = {("Frogs", "Ponds"): "inside", ("Flat", "Rent"): "project", ("Rent", "home"): "tag"}
    assert edges() == made | {("Rent", "Savings"): "suggested"}
    client.put(f"{PAGES}/{rent['id']}/connections/{savings['id']}")
    assert edges()["Rent", "Savings"] == "connected"
    client.delete(f"{PAGES}/{rent['id']}/connections/{savings['id']}")
    body = {"kind": "page", "value": savings["id"]}
    client.post(f"{PAGES}/{rent['id']}/dismissals", json=body)
    assert edges() == made
    client.delete(f"{PAGES}/{child['id']}")
    assert ("Frogs", "Ponds") not in edges()


def test_alike_pages_form_a_topic_named_by_their_words(client, ai, make_page):
    pytest.importorskip("sklearn")
    for n in range(3):
        make_page(f"Bread {n}", "Knead dough, then bake sourdough loaves")
        make_page(f"Match {n}", "Football players scored several goals")
    index_all(ai)
    topics = client.get("/api/v1/graph").json()["topics"]
    assert [len(t["page_ids"]) for t in topics] == [3, 3]
    assert "sourdough" in " ".join(t["name"] for t in topics) or "bake" in topics[0]["name"]

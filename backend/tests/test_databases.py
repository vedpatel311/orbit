import json

import pytest
from fakes import FakeProvider

D, R = "/api/v1/databases", "/api/v1/records"


def col(id, type, *options, **extra):
    names = [{"id": o.lower(), "name": o, "color": "blue"} for o in options]
    return {"id": id, "name": id.capitalize(), "type": type, "options": names, **extra}


JOBS = {
    "name": "Applications",
    "title_name": "Company",
    "properties": [
        col("position", "text"),
        col("applied", "date"),
        col("status", "status", "Open", "Interview", "Closed"),
        col("pay", "number"),
        col("remote", "checkbox"),
        col("tags", "multi_select", "Big", "Small"),
        col("link", "url"),
        col("contact", "email"),
        col("notes", "relation", target="pages"),
    ],
}


@pytest.fixture
def jobs(client):
    response = client.post(D, json=JOBS)
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def add(client, jobs):
    def add(title, **values):
        response = client.post(f"{D}/{jobs['id']}/records", json={"title": title, "values": values})
        assert response.status_code == 201, response.text
        return response.json()

    return add


def test_records_keep_values_of_every_type(client, jobs, add, make_page):
    page = make_page("Call with Acme")
    values = {
        "position": "Engineer",
        "applied": "2026-05-04",
        "status": "open",
        "pay": 52000.5,
        "remote": True,
        "tags": ["big", "small"],
        "link": "https://example.com/job",
        "contact": "hr@example.com",
        "notes": [page["id"]],
    }
    made = add("Acme", **values)
    assert made["values"] == values
    found = client.get(f"{D}/{jobs['id']}").json()
    assert found["linked"] == {page["id"]: "Call with Acme"}
    assert [v["kind"] for v in found["views"]] == ["table", "board", "calendar"]
    client.patch(f"{R}/{made['id']}", json={"values": {"pay": None, "position": "Lead"}})
    after = client.get(f"{R}/{made['id']}").json()["values"]
    assert "pay" not in after and after["position"] == "Lead" and after["remote"] is True


@pytest.mark.parametrize(
    ("column", "value"),
    [
        ("applied", "4 May"),
        ("status", "nowhere"),
        ("pay", "much"),
        ("pay", True),
        ("remote", "yes"),
        ("tags", ["huge"]),
        ("tags", "big"),
        ("link", "javascript:alert(1)"),
        ("contact", "nobody"),
        ("unknown", "x"),
    ],
)
def test_values_that_do_not_fit_are_refused(client, jobs, column, value):
    body = {"title": "Acme", "values": {column: value}}
    assert client.post(f"{D}/{jobs['id']}/records", json=body).status_code == 422
    assert client.get(f"{D}/{jobs['id']}").json()["records"] == []


def test_records_are_found_moved_and_restored(client, jobs, add):
    a, b, c = add("Acme", position="Beekeeper"), add("Bolt"), add("Cog")
    client.patch(f"{R}/{c['id']}", json={"before_id": a["id"]})
    client.patch(f"{R}/{a['id']}", json={"before_id": ""})
    order = [r["title"] for r in client.get(f"{D}/{jobs['id']}").json()["records"]]
    assert order == ["Cog", "Bolt", "Acme"]

    def hits():
        return [h["title"] for h in client.get("/api/v1/search", params={"q": "beekeeper"}).json()]

    assert hits() == ["Acme"]
    client.delete(f"{R}/{a['id']}")
    assert hits() == []
    assert client.post(f"/api/v1/trash/record/{a['id']}/restore").status_code == 204
    assert hits() == ["Acme"]
    client.delete(f"{R}/{b['id']}")
    client.delete(f"{D}/{jobs['id']}")
    assert hits() == [] and client.get(f"{D}/{jobs['id']}").status_code == 404
    # The record can only come back with its database.
    assert [i["kind"] for i in client.get("/api/v1/trash").json()] == ["database"]
    client.post(f"/api/v1/trash/database/{jobs['id']}/restore")
    assert hits() == ["Acme"]
    client.delete(f"{D}/{jobs['id']}")
    assert client.delete(f"/api/v1/trash/database/{jobs['id']}").status_code == 204
    assert client.get("/api/v1/trash").json() == []


def test_changing_a_column_keeps_what_fits_and_asks_before_losing(client, jobs, add):
    add("Acme", position="12")
    add("Bolt", position="many")
    url = f"{D}/{jobs['id']}"
    properties = jobs["properties"]

    def change(type, **extra):
        new = [p | {"type": type} if p["id"] == "position" else p for p in properties]
        return client.patch(url, json={"properties": new, **extra})

    refused = change("number")
    assert refused.status_code == 409 and refused.json()["error"]["details"] == {"lost": 1}
    assert client.get(url).json()["records"][1]["values"] == {"position": "many"}
    chosen = change("select").json()
    options = next(p for p in chosen["properties"] if p["id"] == "position")["options"]
    assert [o["name"] for o in options] == ["12", "many"]
    changed = change("number", lose_values=True).json()
    assert [r["values"] for r in changed["records"]] == [{"position": 12}, {}]


def test_a_removed_column_can_come_back_with_its_values(client, jobs, add):
    add("Acme", position="Engineer", status="open")
    url = f"{D}/{jobs['id']}"
    fewer = [p for p in jobs["properties"] if p["id"] not in ("position", "status")]
    after = client.patch(url, json={"properties": fewer}).json()
    assert after["records"][0]["values"] == {} and after["views"][1]["group_by"] is None
    back = client.patch(url, json={"properties": jobs["properties"]}).json()
    assert back["records"][0]["values"] == {"position": "Engineer", "status": "open"}


def test_designs_that_make_no_sense_are_refused(client):
    for properties in (
        [col("a", "text"), col("a", "text")],
        [col("name", "text")],
        [col("a", "select", "X", "x")],
        [col("a", "relation", target="nowhere")],
        [col("a", "script")],
    ):
        body = {"name": "Odd", "properties": properties}
        assert client.post(D, json=body).status_code in (404, 422), properties


def upload(client, text, name="Books.csv"):
    data = text if isinstance(text, bytes) else text.encode()
    return client.post(f"{D}/import", files={"file": (name, data, "text/csv")})


def test_csv_columns_get_fitting_types(client):
    text = (
        "Title;Pages;Read;Bought;Genre;Phone;Site\n"
        "Dune;412;yes;31.01.2025;Novel;0171;https://example.com\n"
        "Emma;1,474;no;02.02.2025;Novel;0172;\n"
        "Ulysses;;no;;Classic;0173;\n"
        "Beloved;324;yes;;Classic;0174;\n"
    )
    made = upload(client, text).json()
    assert made["name"] == "Books" and made["title_name"] == "Title"
    types = {p["name"]: p["type"] for p in made["properties"]}
    assert types == {
        "Pages": "number",
        "Read": "checkbox",
        "Bought": "date",
        "Genre": "select",
        "Phone": "text",
        "Site": "url",
    }
    ids = {p["name"]: p["id"] for p in made["properties"]}
    values = [r["values"] for r in made["records"]]
    assert values[0][ids["Bought"]] == "2025-01-31" and values[1][ids["Pages"]] == 1474
    assert ids["Pages"] not in values[2]


def test_unclear_dates_stay_text(client):
    made = upload(client, "Name,Day\nA,03/04/2025\nB,05/06/2025\n").json()
    assert made["properties"][0]["type"] == "text"
    made = upload(client, "Name,Day\nA,03/04/2025\nB,05/16/2025\n").json()
    day = made["properties"][0]
    assert day["type"] == "date" and made["records"][0]["values"][day["id"]] == "2025-03-04"


def test_export_can_be_read_back_and_runs_no_formulas(client, jobs, add):
    add("=HYPERLINK(1)", position='He said "hi",\nbye', pay=-5, tags=["big", "small"], remote=True)
    response = client.get(f"{D}/{jobs['id']}/export.csv")
    assert response.headers["content-type"].startswith("text/csv")
    assert "'=HYPERLINK" in response.text and ",-5," in response.text
    record = upload(client, response.content).json()["records"][0]
    assert record["title"] == "=HYPERLINK(1)"
    assert 'He said "hi",\nbye' in record["values"].values()


def test_files_that_are_no_csv_are_refused(client):
    for data in (b"", b"PK\x03\x04\x00\x00\x00"):
        assert upload(client, data).status_code == 422
    assert client.get(D).json() == []


def test_words_become_a_design_that_is_not_stored(client):
    design = {
        "name": "job applications",
        "title": "company",
        "columns": [
            {"name": "Company", "type": "text"},
            {"name": "interview_date", "type": "date"},
            {"name": "Status", "type": "status", "choices": ["Applied", "applied ", "Offer"]},
            {"name": "status", "type": "text"},
        ],
    }
    client.app.state.ai.provider_for = lambda _: FakeProvider(json.dumps(design))
    found = client.post(f"{D}/draft", json={"text": "Track my job applications"}).json()
    assert [p["name"] for p in found["properties"]] == ["Interview date", "Status"]
    assert client.get(D).json() == []
    assert client.post(D, json=found).status_code == 201

import io
import zipfile

import pytest
from pypdf import PdfWriter

from app.services import extract, files

F = "/api/v1/files"
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
DOC = f"""<w:document {W}><w:body>
<w:p><w:r><w:t>Tenancy </w:t></w:r><w:r><w:t>agreement</w:t></w:r></w:p>
<w:p><w:r><w:t>Deposit: 900</w:t></w:r></w:p></w:body></w:document>"""


def zipped(**parts):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        for name, content in parts.items():
            z.writestr(name.replace("__", "/") + ".xml", content)
    return data.getvalue()


@pytest.fixture
def upload(client):
    def upload(name, data):
        response = client.post(F, files={"file": (name, data)})
        assert response.status_code == 201, response.text
        while files.step(client.app.state.database, client.app.state.config):
            pass
        return client.get(f"{F}/{response.json()['id']}").json()

    return upload


def hits(client, q):
    return [h["kind"] for h in client.get("/api/v1/search", params={"q": q}).json()]


def test_a_word_file_can_be_read_and_found(client, upload):
    found = upload("Lease.docx", zipped(word__document=DOC))
    assert found["text"] == "Tenancy agreement\nDeposit: 900"
    assert found["text_state"] == "read"
    assert hits(client, "tenancy") == ["file"]


def test_excel_and_powerpoint(upload):
    sheet = """<worksheet><sheetData>
    <row><c t="s"><v>1</v></c><c t="s"><v>0</v></c></row>
    <row><c t="inlineStr"><is><t>Tea</t></is></c><c><v>3.5</v></c></row></sheetData></worksheet>"""
    shared = "<sst><si><t>Price</t></si><si><r><t>Th</t></r><r><t>ing</t></r></si></sst>"
    book = zipped(xl__sharedStrings=shared, xl__worksheets__sheet1=sheet)
    assert upload("Costs.xlsx", book)["text"] == "Thing\tPrice\nTea\t3.5"
    slide = "<sld><p><r><t>{}</t></r></p></sld>"
    deck = zipped(
        ppt__slides__slide10=slide.format("Last"), ppt__slides__slide2=slide.format("First")
    )
    assert upload("Talk.pptx", deck)["text"] == "First\n\nLast"


def test_a_file_that_cannot_be_read_says_so(client, upload):
    broken = upload("Broken.docx", b"PK\x03\x04 nothing")
    assert broken["text_state"] == "problem" and "damaged" in broken["problem"]
    bomb = '<!DOCTYPE a [<!ENTITY x "xx">]><w:document/>'
    for encoding in ("utf-8", "utf-16"):
        part = zipped(word__document=bomb.encode(encoding))
        assert upload(f"Bomb {encoding}.docx", part)["text_state"] == "problem"
    pdf = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(100, 100)
    writer.write(pdf)
    assert "pictures" in upload("Scan.pdf", pdf.getvalue())["problem"]
    assert upload("Song.mp3", b"ID3x")["text_state"] == "none"
    assert hits(client, "song") == ["file"]


def test_huge_parts_are_refused(monkeypatch, tmp_path):
    monkeypatch.setattr(extract, "MAX_PART", 50)
    path = tmp_path / "x"
    path.write_bytes(zipped(word__document=DOC))
    with pytest.raises(extract.Invalid):
        extract.text_of(path, extract.OFFICE + "wordprocessingml.document")


def test_name_folder_and_links(client, upload, make_page):
    page = make_page("Flat")
    file = upload("notes.txt", b"Gas meter 123")
    url = f"{F}/{file['id']}"
    changes = {
        "name": "Meter readings",
        "folder": "  Home   papers ",
        "links": [{"kind": "page", "id": page["id"]}],
    }
    saved = client.patch(url, json=changes).json()
    assert (saved["name"], saved["folder"]) == ("Meter readings.txt", "Home papers")
    assert saved["links"] == [{"kind": "page", "id": page["id"], "title": "Flat"}]
    assert hits(client, "readings") == ["file"] and hits(client, "meter 123") == ["file"]
    query = {"linked_kind": "page", "linked_id": page["id"]}
    assert [f["name"] for f in client.get(F, params=query).json()] == ["Meter readings.txt"]
    missing = {"links": [{"kind": "project", "id": "x"}]}
    assert client.patch(url, json=missing).status_code == 404
    assert client.patch(url, json={"name": "../../etc/passwd"}).json()["name"] == "passwd.txt"


def test_a_file_in_use_is_not_deleted(client, upload):
    file = upload("notes.txt", b"hello")
    url = f"{F}/{file['id']}"
    block = {
        "id": "a",
        "type": "file",
        "props": {"url": f"/api/v1/files/{file['id']}/content", "name": "notes.txt"},
        "children": [],
    }
    page = client.post("/api/v1/pages", json={"title": "Uses it", "content": [block]}).json()
    refused = client.delete(url)
    assert refused.status_code == 409 and "Uses it" in refused.text
    assert client.get(url).json()["used_in"][0]["id"] == page["id"]
    # Still used while the page could come back.
    client.delete(f"/api/v1/pages/{page['id']}")
    assert client.delete(url).status_code == 409


def test_trash_restore_and_delete(client, upload):
    file = upload("notes.txt", b"ferret")
    url, disk = f"{F}/{file['id']}", client.app.state.config.uploads_dir
    assert client.delete(url).status_code == 204
    assert client.get(F).json() == [] and hits(client, "ferret") == []
    # Adding the same file again brings it back.
    assert upload("again.txt", b"ferret")["id"] == file["id"]
    assert hits(client, "ferret") == ["file"]
    client.delete(url)
    assert [i["title"] for i in client.get("/api/v1/trash").json()] == ["notes.txt"]
    assert client.post(f"/api/v1/trash/file/{file['id']}/restore").status_code == 204
    client.delete(url)
    assert client.delete(f"/api/v1/trash/file/{file['id']}").status_code == 204
    assert client.get(url).status_code == 404
    assert [p for p in disk.rglob("*") if p.is_file()] == []

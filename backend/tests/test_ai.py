import json
from datetime import date

import httpx
import pytest
from conftest import para
from fakes import FakeEmbedder, FakeProvider
from pydantic import BaseModel

from app.ai.provider import (
    ModelUnavailable,
    OllamaProvider,
    OpenAICompatibleProvider,
    complete,
    complete_as,
)
from app.ai.settings import AiSettings
from app.models import Chunk
from app.services import assistant, semantic


@pytest.fixture
def ai(client):
    runtime = client.app.state.ai
    runtime.embedder = runtime.index.embedder = FakeEmbedder()
    return runtime


def index_all(ai):
    while ai.index_step():
        pass


def use(ai, provider):
    ai.provider_for = lambda settings: provider
    return provider


def events(response):
    assert response.status_code == 200, response.text
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data:")]


def server(settings, handler):
    kind = OllamaProvider if settings.provider == "ollama" else OpenAICompatibleProvider
    return kind(settings, transport=httpx.MockTransport(handler))


# --- the model connection


def test_ollama_streams_text_and_asks_for_no_reasoning():
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        parts = [{"message": {"content": "Hel"}}, {"message": {"content": "lo"}}, {"done": True}]
        return httpx.Response(200, text="\n".join(map(json.dumps, parts)))

    provider = server(AiSettings(context_tokens=4096), handler)
    assert complete(provider, [{"role": "user", "content": "hi"}], max_tokens=99) == "Hello"
    assert seen["think"] is False
    assert (seen["options"]["num_ctx"], seen["options"]["num_predict"]) == (4096, 99)


def test_openai_compatible_servers_work_too():
    def handler(request):
        assert request.url.path == "/v1/chat/completions"
        part = {"choices": [{"delta": {"content": "Yes"}}]}
        return httpx.Response(200, text=f"data: {json.dumps(part)}\n\ndata: [DONE]\n\n")

    provider = server(AiSettings(provider="openai"), handler)
    assert complete(provider, [{"role": "user", "content": "hi"}]) == "Yes"


def test_failures_become_messages_a_person_can_use():
    def down(request):
        raise httpx.ConnectError("refused")

    def slow(request):
        raise httpx.ReadTimeout("slow")

    for handler, words in [
        (down, "isn't running"),
        (slow, "too long"),
        (lambda r: httpx.Response(404, json={}), "isn't installed"),
    ]:
        with pytest.raises(ModelUnavailable, match=words):
            complete(server(AiSettings(), handler), [{"role": "user", "content": "hi"}])


def test_structured_answers_are_checked_and_retried_once():
    class Shape(BaseModel):
        n: int

    assert complete_as(FakeProvider("nonsense", '{"n": 3}'), [], Shape).n == 3
    with pytest.raises(ModelUnavailable):
        complete_as(FakeProvider("no", '{"n": "x"}'), [], Shape)


def test_the_model_server_must_be_on_this_computer(client):
    for url in (
        "https://api.example.com",
        "http://192.168.1.5:11434",
        "file:///etc",
        "http://127.0.0.1.evil.com",
    ):
        response = client.patch("/api/v1/ai/settings", json={"base_url": url})
        assert response.status_code == 422, url
        assert "this computer" in response.json()["error"]["message"]
    ok = client.patch("/api/v1/ai/settings", json={"base_url": "http://localhost:1234/"})
    assert ok.json()["base_url"] == "http://localhost:1234"


# --- passages


def test_passages_stay_short_and_lose_no_words():
    body = "\n".join(f"Line {n} " + "word " * (n % 40) for n in range(200)) + "\n" + "x" * 3000
    passages = semantic.split(body)
    assert all(len(p) <= semantic.PASSAGE_CHARS + semantic.OVERLAP_CHARS + 20 for p in passages)
    joined = " ".join(" ".join(passages).split()) + " "
    assert all(f"Line {n} " in joined for n in range(200))
    assert joined.count("x") >= 3000
    assert semantic.split("  \n\n ") == []


def test_only_changed_passages_are_encoded_again(client, ai, make_page):
    paragraphs = [para(f"{w} " * 100) for w in ("alpha", "bravo", "delta")]
    page = make_page("Long", content=paragraphs)
    index_all(ai)
    assert len(ai.embedder.encoded) == 3
    paragraphs[2] = para("gamma " * 100)
    client.put(
        f"/api/v1/pages/{page['id']}", json={"base_version": page["version"], "content": paragraphs}
    )
    index_all(ai)
    assert len(ai.embedder.encoded) == 4


def test_trashed_pages_leave_no_passages(client, ai, make_page):
    page = make_page("Secret", "private words")
    index_all(ai)
    client.delete(f"/api/v1/pages/{page['id']}")
    with ai.database.read_session() as db:
        assert db.query(Chunk).count() == 0
    assert client.get("/api/v1/search", params={"q": "private"}).json() == []
    client.post(f"/api/v1/pages/trash/{page['id']}/restore")
    index_all(ai)
    with ai.database.read_session() as db:
        assert db.query(Chunk).count() == 1


def test_an_edit_during_encoding_is_not_lost(client, ai, make_page):
    page = make_page("Note", "first version")
    encode = ai.embedder.encode

    def edit_meanwhile(texts):
        ai.embedder.encode = encode
        body = [para("second version")]
        client.put(
            f"/api/v1/pages/{page['id']}", json={"base_version": page["version"], "content": body}
        )
        return encode(texts)

    ai.embedder.encode = edit_meanwhile
    index_all(ai)
    with ai.database.read_session() as db:
        assert [c.text for c in db.query(Chunk)] == ["second version"]


# --- search


def test_search_finds_meaning_and_says_so(client, ai, make_page):
    make_page("Finances", "The budget for spring")
    make_page("Garden", "Tomatoes and beans")
    index_all(ai)
    [hit] = client.get("/api/v1/search", params={"q": "money"}).json()
    assert (hit["title"], hit["match"]) == ("Finances", "meaning")
    assert "budget" in hit["snippet"]
    client.patch("/api/v1/ai/settings", json={"semantic_search": False})
    assert client.get("/api/v1/search", params={"q": "money"}).json() == []


def test_search_works_without_the_model(client, ai, make_page):
    make_page("Finances", "The budget for spring")
    ai.embedder.state = "missing"
    assert not ai.index_step()
    hits = client.get("/api/v1/search", params={"q": "what is the spring budget like?"}).json()
    assert [h["title"] for h in hits] == ["Finances"]


# --- the assistant


def test_an_answer_cites_its_sources_and_is_kept(client, ai, make_page):
    page = make_page("Doctor", "The doctor is Ines Moreau, on Hill Street")
    index_all(ai)
    provider = use(ai, FakeProvider("Ines Moreau [1].", "Hill Street [1]."))
    got = events(client.post("/api/v1/ai/ask", json={"question": "Who is my physician?"}))
    assert got[0]["sources"][0]["entity_id"] == page["id"]
    assert "".join(e["text"] for e in got if e["type"] == "text") == "Ines Moreau [1]."
    assert "Ines Moreau, on Hill Street" in provider.prompts[0][-1]["content"]

    chat = got[0]["conversation_id"]
    events(client.post("/api/v1/ai/ask", json={"question": "Where?", "conversation_id": chat}))
    assert "Ines Moreau [1]." in [m["content"] for m in provider.prompts[1]]
    stored = client.get(f"/api/v1/ai/conversations/{chat}").json()
    assert [m["role"] for m in stored] == ["user", "assistant"] * 2
    assert [s["entity_id"] for s in stored[1]["sources"]] == [page["id"]]
    client.delete(f"/api/v1/ai/conversations/{chat}")
    assert client.get("/api/v1/ai/conversations").json() == []


def test_with_no_sources_the_model_is_not_asked_to_guess(client, ai):
    provider = use(ai, FakeProvider())
    got = events(client.post("/api/v1/ai/ask", json={"question": "Who won the election?"}))
    assert "couldn't find" in got[1]["text"]
    assert provider.prompts == []


def test_broad_questions_read_recent_pages(client, ai, make_page):
    make_page("Garden", "Tomatoes need a trellis")
    provider = use(ai, FakeProvider("You wrote about tomatoes [1]."))
    question = "What have I written about lately?"
    got = events(client.post("/api/v1/ai/ask", json={"question": question}))
    assert [s["title"] for s in got[0]["sources"]] == ["Garden"]
    assert "Tomatoes need a trellis" in provider.prompts[0][-1]["content"]


def test_deadlines_reach_the_assistant(client, ai):
    client.post("/api/v1/tasks", json={"title": "File taxes", "due_date": "2020-01-05"})
    provider = use(ai, FakeProvider("File taxes [1]."))
    events(client.post("/api/v1/ai/ask", json={"question": "What is overdue?"}))
    assert "Overdue:\n- File taxes, Sunday 05 January" in provider.prompts[0][-1]["content"]


@pytest.mark.parametrize(
    ("today", "week_start", "expected"),
    [
        # Thursday 3 December 2026.
        ("2026-12-03", "monday", {"today": "03", "later this week": "06", "next week": "07"}),
        # Sunday ends one week and starts the other.
        ("2026-12-06", "monday", {"today": "06", "next week": "13", "after next week": "14"}),
        ("2026-12-06", "sunday", {"today": "06", "later this week": "12", "next week": "13"}),
    ],
)
def test_tasks_are_sorted_into_weeks_for_the_model(today, week_start, expected):
    for name, day in expected.items():
        group = assistant.due_group(date(2026, 12, int(day)), date.fromisoformat(today), week_start)
        assert name in group


def test_when_ai_is_off_nothing_is_stored_and_the_rest_works(client, ai, make_page):
    client.patch("/api/v1/ai/settings", json={"enabled": False})
    response = client.post("/api/v1/ai/ask", json={"question": "Anything?"})
    assert response.status_code == 503
    assert "turned off" in response.json()["error"]["message"]
    assert client.get("/api/v1/ai/conversations").json() == []
    assert client.get("/api/v1/ai/status").json()["ready"] is False
    make_page("Still", "fine")


def test_a_model_that_fails_midway_keeps_the_partial_answer(client, ai, make_page):
    make_page("Doctor", "The doctor is Ines")

    class Breaks(FakeProvider):
        def stream(self, messages, **_):
            yield "Your doctor"
            raise ModelUnavailable("The local model took too long to answer.")

    use(ai, Breaks())
    got = events(client.post("/api/v1/ai/ask", json={"question": "Who is my doctor?"}))
    assert got[-2] == {"type": "error", "message": "The local model took too long to answer."}
    stored = client.get(f"/api/v1/ai/conversations/{got[0]['conversation_id']}").json()
    assert (stored[1]["content"], stored[1]["status"]) == ("Your doctor", "failed")


# --- writing help


def test_writing_help_returns_a_suggestion_and_changes_nothing(client, ai, make_page):
    page = make_page("Draft", "teh plan")
    provider = use(ai, FakeProvider("The plan"))
    got = events(client.post("/api/v1/ai/write", json={"action": "improve", "text": "teh plan"}))
    assert "".join(e["text"] for e in got) == "The plan"
    assert "teh plan" in provider.prompts[0][-1]["content"]
    after = client.get(f"/api/v1/pages/{page['id']}").json()
    assert (after["version"], after["content"]) == (page["version"], page["content"])


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"action": "improve", "text": "  "}, "no text"),
        ({"action": "custom", "text": "Hi"}, "Say what to do"),
        ({"action": "improve", "text": "word " * 9000}, "too long"),
    ],
)
def test_writing_help_refuses_what_it_cannot_do_well(client, ai, body, message):
    provider = use(ai, FakeProvider())
    response = client.post("/api/v1/ai/write", json=body)
    assert response.status_code == 422
    assert message in response.json()["error"]["message"]
    assert provider.prompts == []

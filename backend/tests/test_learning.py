import json

import numpy as np
import pytest
from fakes import FakeEmbedder

from app.models import Feedback
from app.services import learning

PAGES, L = "/api/v1/pages", "/api/v1/learning"


def answers(count, seed=0, follows=1):
    """A made-up user who accepts by the given column of facts, now and then the other way."""
    rng = np.random.default_rng(seed)
    facts = rng.random((count, len(learning.FEATURES)))
    said = (facts[:, follows] + rng.normal(0, 0.15, count) > 0.5).astype(float)
    return facts, said


def test_nothing_is_learned_from_few_or_one_sided_answers():
    facts, said = answers(learning.LEAST_ANSWERS - 1)
    assert not learning.fit(facts, said).active
    facts, said = answers(60)
    said[:] = 1
    said[: learning.LEAST_OF_EACH - 1] = 0
    result = learning.fit(facts, said)
    assert not result.active and result.score is None


def test_a_real_pattern_is_learned():
    result = learning.fit(*answers(80))
    assert result.active and result.score > 0.85 > result.baseline
    likes = {"likeness": 0.5, "shared_tags": 0.95}
    assert result.chance(likes) > 0.7 > 0.3 > result.chance(likes | {"shared_tags": 0.05})


def test_answers_without_a_pattern_change_nothing():
    used = 0
    for seed in range(20):
        facts, _ = answers(60, seed)
        said = np.random.default_rng(seed + 100).integers(0, 2, 60).astype(float)
        used += learning.fit(facts, said).active
    # By chance a few of them look like a pattern.
    assert used <= 8


def test_likeness_stays_in_charge_when_it_says_it_all():
    facts, _ = answers(80)
    said = (facts[:, 0] > 0.5).astype(float)
    assert not learning.fit(facts, said).active


def test_ranked_right():
    a = np.array
    assert learning.ranked_right(a([0.9, 0.1]), a([1, 0])) == 1
    assert learning.ranked_right(a([0.5, 0.5]), a([1, 0])) == 0.5


@pytest.fixture
def notes(client, make_page):
    runtime = client.app.state.ai
    runtime.embedder = runtime.index.embedder = FakeEmbedder()
    text = "The monthly budget for heating and water"
    made = [make_page(t, f"{text} {t}") for t in ("Rent", "Savings", "Insurance")]
    for page, tags in zip(made, (["home"], [], ["home"]), strict=True):
        client.put(f"{PAGES}/{page['id']}/tags", json={"tags": tags})
    while runtime.index_step():
        pass
    return made


def state(client):
    found = client.get(L).json()
    return found["accepted"], found["dismissed"]


def test_answers_are_kept_and_undoing_takes_them_back(client, notes):
    rent, savings, insurance = notes
    url = f"{PAGES}/{rent['id']}"
    client.put(f"{url}/connections/{savings['id']}")
    body = {"kind": "page", "value": insurance["id"]}
    client.post(f"{url}/dismissals", json=body)
    assert state(client) == (1, 1)
    with client.app.state.database.read_session() as db:
        kept = {f.accepted: f.features for f in db.query(Feedback)}
    assert kept[False]["shared_tags"] > 0 == kept[True]["shared_tags"]
    assert set(kept[True]) == set(learning.FEATURES)
    client.post(f"{url}/dismissals", json=body | {"dismissed": False})
    client.delete(f"{url}/connections/{savings['id']}")
    assert state(client) == (0, 0)


def test_learned_order_is_used_and_can_be_forgotten(client, notes):
    rent, savings, insurance = notes

    def related():
        found = client.get(f"{PAGES}/{rent['id']}/connections").json()["related"]
        return [p["title"] for p in found]

    assert set(related()) == {"Savings", "Insurance"}
    # This user only cares for pages with the same tag.
    others = [client.post(PAGES, json={"title": f"p{n}"}).json()["id"] for n in range(41)]
    with client.app.state.database.write_session() as db:
        for n in range(40):
            facts = dict.fromkeys(learning.FEATURES, 0.0)
            facts |= {"likeness": 0.3 + (n * 7 % 40) / 100, "shared_tags": 0.69 * (n % 2)}
            learning.record(db, others[n], others[n + 1], bool(n % 2), facts)
        db.commit()
    assert client.get(L).json()["active"]
    assert related() == ["Insurance"]
    assert client.delete(L).status_code == 204
    assert state(client) == (0, 0) and len(related()) == 2
    assert json.dumps(client.get(L).json()["score"]) == "null"

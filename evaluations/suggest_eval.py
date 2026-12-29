"""Measures suggested tags and related pages against made-up notes with known subjects.

    cd backend && .venv/bin/python ../evaluations/suggest_eval.py [--write]

Each note in turn is treated as new: its own tag is hidden and the other notes keep theirs. It is
compared with the same method on shared words (TF-IDF) instead of vectors. Needs the same things
as search_eval.py.
"""

import argparse
import os
import platform
import sys
import tempfile
from itertools import combinations
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))

import numpy as np  # noqa: E402
from search_data import NOTES  # noqa: E402
from search_eval import open_database, ready_model  # noqa: E402
from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: E402
from suggest_data import ALONE, SUBJECTS  # noqa: E402

from app.services import connections, graph, search  # noqa: E402
from app.services.semantic import SemanticIndex  # noqa: E402

SUBJECT = {note: subject for subject, notes in SUBJECTS.items() for note in notes}
RELATED_CUTOFFS = (0.15, 0.2, 0.25, 0.3, 0.35, 0.4)
TOPIC_CUTOFFS = (0.1, 0.15, 0.2, 0.25, 0.3)
TAG_CUTOFFS = (0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6)


def rates(suggested: dict[str, set], right: dict[str, set]) -> dict[str, float]:
    """Precision, recall and F1 over all suggestions together, and how often there was none."""
    hits = sum(len(suggested[n] & right[n]) for n in suggested)
    made, wanted = sum(map(len, suggested.values())), sum(len(right[n]) for n in suggested)
    precision, recall = hits / made if made else 0, hits / wanted if wanted else 0
    both = precision + recall
    f1 = 2 * precision * recall / both if both else 0
    empty = sum(not s for s in suggested.values()) / len(suggested)
    return {"precision": precision, "recall": recall, "f1": f1, "empty": empty}


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--write", action="store_true", help="save the report")
    write = options.parse_args().write
    with tempfile.TemporaryDirectory() as folder:
        similar, topics, model = by_vectors(
            Path(folder), Path(os.environ.get("ORBIT_MODELS_DIR", folder))
        )
    report = measure({"Meaning (Orbit)": similar, "Shared words": by_words()}, topics, model)
    print(report)
    if write:
        (HERE / "suggest_results.md").write_text(report)


def by_vectors(folder: Path, models: Path):
    database, embedder = open_database(folder), ready_model(models)
    index = SemanticIndex(embedder)
    with database.write_session() as db:
        for key, (title, body) in NOTES.items():
            search.index(db, "page", key, title, body)
        db.commit()
    while index.step(database):
        pass
    with database.read_session() as db:
        ids, directions = index.pages(db)
        topics = {c: together(graph.cluster(ids, directions, c)) for c in TOPIC_CUTOFFS}
        return {n: index.similar_pages(db, n, -1) for n in NOTES}, topics, embedder.name


def together(groups) -> dict[str, float]:
    """Counts pairs of notes: put together by Orbit, and belonging together by subject."""
    pairs = lambda sets: {frozenset(p) for g in sets for p in combinations(g, 2)}  # noqa: E731
    result = rates({"all": pairs(groups)}, {"all": pairs(SUBJECTS.values())})
    return result | {"empty": 1 - sum(map(len, groups)) / len(NOTES)}


def by_words():
    keys = list(NOTES)
    rows = TfidfVectorizer(stop_words="english").fit_transform(" ".join(n) for n in NOTES.values())
    scores = (rows @ rows.T).toarray()
    return {
        n: [(keys[j], float(scores[i, j])) for j in np.argsort(-scores[i]) if j != i]
        for i, n in enumerate(keys)
    }


def top(similar, notes, least):
    return {n: {o for o, s in similar[n][: connections.MOST] if s >= least} for n in notes}


def tags_for(similar, notes, least):
    connections.LEAST_TAG = least
    found = {}
    for n in notes:
        tagged = [
            ([SUBJECT[o]], s, o)
            for o, s in similar[n]
            if o in SUBJECT and s >= connections.LEAST_NEIGHBOUR
        ][: connections.NEIGHBOURS]
        found[n] = {name for name, _, _ in connections.vote(tagged)[: connections.MOST]}
    return found


def measure(ways, topics, model) -> str:
    notes = list(NOTES)
    tuning, test = notes[::2], notes[1::2]
    same = {n: {o for o in SUBJECTS.get(SUBJECT.get(n), []) if o != n} for n in notes}
    tag = {n: {SUBJECT[n]} if n in SUBJECT else set() for n in notes}
    chosen_page, chosen_tag = connections.LEAST_RELATED, connections.LEAST_TAG
    cell = lambda r: " | ".join(f"{r[k]:.2f}" for k in ("precision", "recall", "f1", "empty"))  # noqa: E731
    head = "| Precision | Recall | F1 | No suggestion |"
    lines = [
        "# Suggested tags and related pages",
        "",
        f"Written by `suggest_eval.py`. {len(NOTES)} made-up notes with {len(SUBJECTS)} subjects,"
        f" model `{model}`, on {platform.system()} {platform.machine()}.",
        f"{len(ALONE)} notes have no second one on their subject. The notes and their subjects were"
        " written for this test by Orbit's author, and there are few of them, so treat the numbers"
        " as a comparison and not as what your own notes will give.",
        "",
        f"## On the {len(test)} test notes",
        "",
        f"| What | Compared by {head}",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    sweeps = {}
    for name, similar in ways.items():
        # Each way gets the cut-off that suits it best on the tuning notes.
        page_cut = max(
            RELATED_CUTOFFS + (0.02, 0.05, 0.1),
            key=lambda c, s=similar: rates(top(s, tuning, c), same)["f1"],
        )
        if name.endswith("(Orbit)"):
            page_cut = chosen_page
            sweeps["pages"] = [(c, rates(top(similar, tuning, c), same)) for c in RELATED_CUTOFFS]
            sweeps["tags"] = [(c, rates(tags_for(similar, tuning, c), tag)) for c in TAG_CUTOFFS]
        lines.append(
            f"| Related pages | {name} | {cell(rates(top(similar, test, page_cut), same))} |"
        )
        usual = connections.LEAST_NEIGHBOUR, connections.LEAST_VOTES
        if not name.endswith("(Orbit)"):
            # Likeness by words is a much smaller number, so these floors would silence it.
            connections.LEAST_NEIGHBOUR = connections.LEAST_VOTES = 0.01
        lines.append(f"| Tags | {name} | {cell(rates(tags_for(similar, test, chosen_tag), tag))} |")
        connections.LEAST_NEIGHBOUR, connections.LEAST_VOTES = usual
    for what, used, title in (
        ("pages", chosen_page, "Least likeness of a related page"),
        ("tags", chosen_tag, "Least share of the votes for a tag"),
    ):
        lines += ["", f"## {title}, chosen on the other {len(tuning)} notes", ""]
        lines += [f"Orbit uses {used}.", "", f"| Cut-off {head}", "| --- | --- | --- | --- | --- |"]
        lines += [f"| {c} | {cell(r)} |" for c, r in sweeps[what]]
    lines += [
        "",
        "## Topics in the knowledge graph",
        "",
        "Counted in pairs of notes that land in the same topic. All notes were used, both to choose"
        " the cut-off and to measure, so expect a little less.",
        "",
        f"Orbit uses {graph.LEAST_TOGETHER}.",
        "",
        "| Cut-off | Precision | Recall | F1 | Notes in no topic |",
        "| --- | --- | --- | --- | --- |",
    ]
    lines += [f"| {c} | {cell(r)} |" for c, r in topics.items()]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    main()

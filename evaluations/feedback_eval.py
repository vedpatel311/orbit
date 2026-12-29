"""Measures whether learning from accepted and dismissed connections improves their order.

    cd backend && .venv/bin/python ../evaluations/feedback_eval.py [--write]

The answers are made up: a pretend user looks at pairs of the notes in search_data.py and accepts
those on the same subject. Half of the notes carry their subject as a tag. The learning is Orbit's
own code. It sees some of the answers and is measured on all of the others.
"""

import argparse
import os
import platform
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))

import numpy as np  # noqa: E402
from search_data import NOTES  # noqa: E402
from search_eval import open_database, ready_model  # noqa: E402
from suggest_data import SUBJECTS  # noqa: E402

from app.models import Page  # noqa: E402
from app.services import learning, pages, search, tags  # noqa: E402
from app.services.semantic import SemanticIndex  # noqa: E402

SUBJECT = {note: subject for subject, notes in SUBJECTS.items() for note in notes}
SIZES = (20, 30, 60, 120)
ROUNDS = 200
# Lower than Orbit's own cut-off, or 40 notes would give too few pairs to measure with.
LEAST = 0.1


def pairs(folder: Path, models: Path) -> tuple[np.ndarray, np.ndarray, str]:
    database, embedder = open_database(folder), ready_model(models)
    index = SemanticIndex(embedder)
    with database.write_session() as db:
        for n, (key, (title, body)) in enumerate(NOTES.items()):
            db.add(Page(id=key, title=title, plain_text=body, content=[]))
            db.flush()
            if n % 2 and key in SUBJECT:
                tags.set_tags(db, "page", key, [SUBJECT[key]])
            search.index(db, "page", key, title, body)
        db.commit()
    while index.step(database):
        pass
    facts, same = [], []
    with database.read_session() as db:
        for key in NOTES:
            alike = {o: s for o, s in index.similar_pages(db, key, LEAST) if o > key}
            for other, found in learning.measure(db, pages.get(db, key), alike).items():
                facts.append([found[f] for f in learning.FEATURES])
                same.append(key in SUBJECT and SUBJECT[key] == SUBJECT.get(other))
    return np.array(facts), np.array(same, dtype=float), embedder.name


def trial(facts, answers, size: int, rng) -> tuple[float, float, bool]:
    """Order of the unseen pairs by likeness, and by what Orbit would use after these answers."""
    order = rng.permutation(len(facts))
    seen, rest = order[:size], order[size:]
    learned = learning.fit(facts[seen], answers[seen])
    plain = learning.ranked_right(facts[rest, 0], answers[rest])
    if not learned.active:
        return plain, plain, False
    scores = learning._predict(learned.model, facts[rest])
    return plain, learning.ranked_right(scores, answers[rest]), True


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--write", action="store_true", help="save the report")
    write = options.parse_args().write
    with tempfile.TemporaryDirectory() as folder:
        models = Path(os.environ.get("ORBIT_MODELS_DIR", folder))
        facts, same, model = pairs(Path(folder), models)
    rng = np.random.default_rng(1)
    lines = [
        "# Learning from accepted and dismissed connections",
        "",
        f"Written by `feedback_eval.py`. {len(facts)} pairs of made-up notes, of which"
        f" {int(same.sum())} are on the same subject, model `{model}`, on {platform.system()}"
        f" {platform.machine()}.",
        "The answers are those of a pretend user and not of a person, and half of the notes have"
        " their subject as a tag, which makes the pattern easy to find. This shows that the"
        " learning works and when it stays out of the way, not how much it will help you.",
        "",
        "The numbers are the share of pairs of one accepted and one dismissed suggestion that are"
        " ranked the right way round, among answers that the learning didn't see. 0.5 is guessing."
        f" Each row is the average of {ROUNDS} random choices of what it saw.",
        "",
        "| User | Answers seen | By likeness | With learning | Learning was used |",
        "| --- | --- | --- | --- | --- |",
    ]
    # As many are accepted by chance as are on the same subject, but others each time.
    users = {
        "Accepts the same subject": lambda: same,
        "Answers by chance": lambda: rng.permutation(same),
    }
    for name, answers in users.items():
        for size in SIZES:
            runs = [trial(facts, answers(), size, rng) for _ in range(ROUNDS)]
            plain, learned, used = np.mean(runs, axis=0)
            lines.append(f"| {name} | {size} | {plain:.2f} | {learned:.2f} | {used:.0%} |")
    lines += [
        "",
        f"Orbit needs {learning.LEAST_ANSWERS} answers with at least {learning.LEAST_OF_EACH} of"
        f" each kind, and uses what it learned only if it is better by {learning.LEAST_GAIN} than"
        " likeness and than guessing, on answers it held back. The margin was set after looking at"
        " results on these same pairs.",
    ]
    report = "\n".join(lines) + "\n"
    print(report)
    if write:
        (HERE / "feedback_results.md").write_text(report)


if __name__ == "__main__":
    main()

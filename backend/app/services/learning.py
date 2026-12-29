"""Learns from accepted and dismissed connections which ones this user finds useful.

A small logistic regression over a few plain facts about two pages. It is only used once there are
enough answers of both kinds, and only if it predicts answers it hasn't seen better than likeness
alone does. Until then suggestions are ranked by likeness.
"""

import math
import re
from dataclasses import dataclass

import numpy as np
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import EntityTag, Feedback, Page, ProjectPage
from app.services.search import STOP_WORDS

FEATURES = (
    "likeness",
    "shared_tags",
    "same_project",
    "same_parent",
    "title_words",
    "days_apart",
    "length_difference",
)
LEAST_ANSWERS = 30
LEAST_OF_EACH = 8
# How much better than likeness alone, and than guessing, it must be on held-back answers.
LEAST_GAIN = 0.05
FOLDS = 5
# Suggestions that are this unlikely to be accepted aren't made.
LEAST_CHANCE = 0.2


@dataclass
class Learned:
    accepted: int
    dismissed: int
    # How often a random accepted suggestion ranks above a random dismissed one, on held-back
    # answers. None until there are enough of them.
    score: float | None = None
    baseline: float | None = None
    model: tuple[np.ndarray, np.ndarray, np.ndarray] | None = None

    @property
    def active(self) -> bool:
        return self.model is not None

    def chance(self, features: dict[str, float]) -> float:
        return float(_predict(self.model, np.array([[features.get(f, 0.0) for f in FEATURES]]))[0])


def measure(db: Session, page: Page, likeness: dict[str, float]) -> dict[str, dict[str, float]]:
    """The facts about a page and each of the others, given how alike they are."""
    ids = [page.id, *likeness]
    tags: dict[str, set] = {i: set() for i in ids}
    for tag, other in db.execute(
        select(EntityTag.tag_id, EntityTag.entity_id).where(
            EntityTag.kind == "page", EntityTag.entity_id.in_(ids)
        )
    ):
        tags[other].add(tag)
    projects: dict[str, set] = {i: set() for i in ids}
    for project, other in db.execute(
        select(ProjectPage.project_id, ProjectPage.page_id).where(ProjectPage.page_id.in_(ids))
    ):
        projects[other].add(project)
    rows = db.execute(
        select(Page.id, Page.title, Page.parent_id, Page.created_at, Page.plain_text).where(
            Page.id.in_(likeness)
        )
    )
    mine, size = _words(page.title), math.log1p(len(page.plain_text))
    out = {}
    for other, title, parent, created, text in rows:
        theirs = _words(title)
        out[other] = {
            "likeness": likeness[other],
            "shared_tags": math.log1p(len(tags[page.id] & tags[other])),
            "same_project": float(bool(projects[page.id] & projects[other])),
            "same_parent": float(parent is not None and parent == page.parent_id),
            "title_words": len(mine & theirs) / max(1, len(mine | theirs)),
            "days_apart": math.log1p(abs((page.created_at - created).total_seconds()) / 86_400),
            "length_difference": abs(size - math.log1p(len(text))),
        }
    return out


def _words(title: str) -> set[str]:
    return {w for w in re.findall(r"\w+", title.lower()) if w not in STOP_WORDS}


def record(db: Session, a: str, b: str, accepted: bool, features: dict[str, float]) -> None:
    first, second = sorted((a, b))
    db.merge(Feedback(first_id=first, second_id=second, accepted=accepted, features=features))


def take_back(db: Session, a: str, b: str, accepted: bool) -> None:
    """The user undid it, so it says nothing any more."""
    found = db.get(Feedback, tuple(sorted((a, b))))
    if found and found.accepted == accepted:
        db.delete(found)


def forget(db: Session) -> None:
    db.execute(delete(Feedback))
    db.commit()


def learn(db: Session) -> Learned:
    rows = db.execute(
        select(Feedback.features, Feedback.accepted).order_by(
            Feedback.created_at, Feedback.first_id, Feedback.second_id
        )
    ).all()
    facts = np.array([[f.get(name, 0.0) for name in FEATURES] for f, _ in rows], dtype=float)
    return fit(facts, np.array([accepted for _, accepted in rows], dtype=float))


def fit(facts: np.ndarray, answers: np.ndarray) -> Learned:
    accepted = int(answers.sum())
    result = Learned(accepted=accepted, dismissed=len(answers) - accepted)
    if len(answers) < LEAST_ANSWERS or min(accepted, result.dismissed) < LEAST_OF_EACH:
        return result
    held_back = np.zeros(len(answers))
    # Every fold gets its share of both kinds.
    fold = np.zeros(len(answers), dtype=int)
    for kind in (0, 1):
        places = np.flatnonzero(answers == kind)
        fold[places] = np.arange(len(places)) % FOLDS
    for n in range(FOLDS):
        test = fold == n
        held_back[test] = _predict(_train(facts[~test], answers[~test]), facts[test])
    result.score = ranked_right(held_back, answers)
    result.baseline = ranked_right(facts[:, 0], answers)
    if result.score >= max(result.baseline, 0.5) + LEAST_GAIN:
        result.model = _train(facts, answers)
    return result


def ranked_right(scores: np.ndarray, answers: np.ndarray) -> float:
    """The area under the ROC curve: 0.5 is guessing, 1 is always right."""
    yes, no = scores[answers == 1][:, None], scores[answers == 0][None, :]
    return float(np.mean((yes > no) + 0.5 * (yes == no)))


def _train(facts: np.ndarray, answers: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    middle, spread = facts.mean(0), facts.std(0)
    spread[spread < 1e-9] = 1
    x = np.column_stack([np.ones(len(facts)), (facts - middle) / spread])
    weights = np.zeros(x.shape[1])
    # Keeps the weights small, except the first, which only says how often anything is accepted.
    hold = np.diag([0.0] + [1.0] * facts.shape[1])
    for _ in range(25):
        p = _sigmoid(x @ weights)
        slope = x.T @ (p - answers) + hold @ weights
        curve = x.T @ (x * (p * (1 - p))[:, None]) + hold + 1e-6 * np.eye(len(weights))
        step = np.linalg.solve(curve, slope)
        weights -= step
        if np.abs(step).max() < 1e-6:
            break
    return middle, spread, weights


def _predict(model, facts: np.ndarray) -> np.ndarray:
    middle, spread, weights = model
    return _sigmoid(weights[0] + ((facts - middle) / spread) @ weights[1:])


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1 / (1 + np.exp(-np.clip(x, -30, 30)))

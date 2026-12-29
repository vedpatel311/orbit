"""Stand-ins for the models, so tests are exact and need nothing installed."""

import hashlib
import re

import numpy as np

from app.ai.provider import ModelInfo

# Words the fake treats as meaning the same.
SAME = {"money": "budget", "savings": "budget", "physician": "doctor", "clinic": "doctor"}


class FakeEmbedder:
    name = "fake"
    state = "ready"

    def __init__(self):
        self.encoded: list[str] = []

    def warm(self):
        return self.state == "ready"

    def download(self):
        self.state = "ready"

    def encode(self, texts):
        self.encoded += texts
        rows = np.zeros((len(texts), 256), dtype=np.float32)
        for row, text in zip(rows, texts, strict=True):
            for word in re.findall(r"\w{4,}", text.lower()):
                word = SAME.get(word, word)
                row[int(hashlib.md5(word.encode()).hexdigest(), 16) % 256] += 1
            row /= np.linalg.norm(row) or 1
        return rows


class FakeProvider:
    """Replies with the given texts in turn, and keeps what it was asked."""

    def __init__(self, *replies: str):
        self.replies = list(replies)
        self.prompts: list[list[dict]] = []

    def models(self):
        return [ModelInfo(name="qwen3.5:4b")]

    def stream(self, messages, *, schema=None, max_tokens=None):
        self.prompts.append(messages)
        reply = self.replies.pop(0)
        for start in range(0, len(reply), 7):
            yield reply[start : start + 7]

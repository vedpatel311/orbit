"""One interface over the model servers Orbit can use. Both run on this computer."""

import json
from collections.abc import Iterator
from typing import Any, Protocol

import httpx
from pydantic import BaseModel, ValidationError

from app.ai.settings import AiSettings
from app.core.errors import OrbitError

Message = dict[str, Any]  # role, content and, for models that can see, base64 "images"


class ModelUnavailable(OrbitError):
    status = 503
    code = "model_unavailable"


class BadAnswer(ModelUnavailable):
    """The model answered, but not in the form it was asked for."""


class ModelInfo(BaseModel):
    name: str
    size: int | None = None


class Provider(Protocol):
    def models(self) -> list[ModelInfo]: ...

    def stream(
        self, messages: list[Message], *, schema: dict | None = None, max_tokens: int | None = None
    ) -> Iterator[str]: ...


class _Http:
    def __init__(self, settings: AiSettings, transport: httpx.BaseTransport | None = None):
        self.settings = settings
        # trust_env is off so that a proxy variable can't route private text elsewhere.
        self.client = httpx.Client(
            base_url=settings.base_url,
            timeout=httpx.Timeout(settings.timeout_seconds, connect=3),
            transport=transport,
            trust_env=False,
        )

    def _lines(self, path: str, body: dict) -> Iterator[str]:
        try:
            with self.client.stream("POST", path, json=body) as response:
                if response.status_code >= 400:
                    response.read()
                    raise ModelUnavailable(self._reason(response))
                yield from response.iter_lines()
        except httpx.TimeoutException as e:
            raise ModelUnavailable("The local model took too long to answer.") from e
        except httpx.HTTPError as e:
            raise ModelUnavailable(self.not_running) from e

    def _get(self, path: str) -> dict:
        try:
            response = self.client.get(path, timeout=3)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as e:
            raise ModelUnavailable(self.not_running) from e

    def _reason(self, response: httpx.Response) -> str:
        if response.status_code == 404:
            return f"The model “{self.settings.model}” isn't installed. Choose one in Settings."
        return "The local model server refused the request."

    not_running = "No model server is answering. Start it and try again."


class OllamaProvider(_Http):
    not_running = "Ollama isn't running. Open the Ollama app and try again."

    def models(self) -> list[ModelInfo]:
        return [
            ModelInfo(name=m["name"], size=m.get("size")) for m in self._get("/api/tags")["models"]
        ]

    def stream(self, messages, *, schema=None, max_tokens=None):
        s = self.settings
        body = {
            "model": s.model,
            "messages": messages,
            "stream": True,
            # Reasoning is off: it is slow on small models and is never shown.
            "think": False,
            "options": {
                "num_ctx": s.context_tokens,
                "num_predict": max_tokens or s.max_tokens,
                "temperature": 0 if schema else s.temperature,
            },
        }
        if schema:
            body["format"] = schema
        for line in self._lines("/api/chat", body):
            if not line:
                continue
            part = json.loads(line)
            if part.get("error"):
                raise ModelUnavailable("The local model stopped with an error.")
            if text := part.get("message", {}).get("content"):
                yield text

    def pull(self, name: str) -> Iterator[dict]:
        """Download a model through Ollama, yielding its progress."""
        for line in self._lines("/api/pull", {"model": name, "stream": True}):
            if not line:
                continue
            part = json.loads(line)
            if part.get("error"):
                raise ModelUnavailable(f"Ollama couldn't download “{name}”.")
            yield {k: part[k] for k in ("status", "total", "completed") if k in part}


class OpenAICompatibleProvider(_Http):
    """LM Studio, llama.cpp and other local servers that speak the same protocol."""

    def models(self) -> list[ModelInfo]:
        return [ModelInfo(name=m["id"]) for m in self._get("/v1/models")["data"]]

    def stream(self, messages, *, schema=None, max_tokens=None):
        s = self.settings
        body = {
            "model": s.model,
            "messages": [_openai_message(m) for m in messages],
            "stream": True,
            "max_tokens": max_tokens or s.max_tokens,
            "temperature": 0 if schema else s.temperature,
        }
        if schema:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "answer", "schema": schema, "strict": True},
            }
        for line in self._lines("/v1/chat/completions", body):
            if not line.startswith("data:") or line.endswith("[DONE]"):
                continue
            choices = json.loads(line[5:]).get("choices") or [{}]
            if text := choices[0].get("delta", {}).get("content"):
                yield text


def _openai_message(message: Message) -> Message:
    if not message.get("images"):
        return message
    images = [
        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{i}"}}
        for i in message["images"]
    ]
    text = {"type": "text", "text": message["content"]}
    return {"role": message["role"], "content": [text, *images]}


def make_provider(settings: AiSettings) -> Provider:
    if not settings.enabled:
        raise ModelUnavailable("AI is turned off in Settings.")
    kind = OllamaProvider if settings.provider == "ollama" else OpenAICompatibleProvider
    return kind(settings)


def complete(provider: Provider, messages: list[Message], max_tokens: int | None = None) -> str:
    return "".join(provider.stream(messages, max_tokens=max_tokens)).strip()


def complete_as[T: BaseModel](
    provider: Provider, messages: list[Message], shape: type[T], max_tokens: int | None = None
) -> T:
    """Ask for JSON in a given shape. The reply is validated, and retried once if it is broken."""
    for _ in range(2):
        reply = "".join(
            provider.stream(messages, schema=shape.model_json_schema(), max_tokens=max_tokens)
        )
        try:
            return shape.model_validate_json(reply)
        except ValidationError:
            continue
    raise BadAnswer("The local model gave an answer Orbit couldn't use. Try again.")

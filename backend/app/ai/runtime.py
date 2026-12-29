"""The AI parts of a running Orbit, kept on `app.state.ai`."""

from collections.abc import Callable

from app.ai import settings as ai_settings
from app.ai.embedder import Embedder, LocalEmbedder
from app.ai.provider import Provider, make_provider
from app.ai.settings import AiSettings
from app.core.config import Config
from app.core.db import Database
from app.services.semantic import SemanticIndex


class AiRuntime:
    def __init__(self, config: Config, database: Database, embedder: Embedder | None = None):
        self.config = config
        self.database = database
        self.embedder = embedder or LocalEmbedder(config.models_path)
        self.index = SemanticIndex(self.embedder)
        self.provider_for: Callable[[AiSettings], Provider] = make_provider

    def settings(self) -> AiSettings:
        with self.database.read_session() as db:
            return ai_settings.load(db, self.config)

    def provider(self) -> Provider:
        return self.provider_for(self.settings())

    def active_index(self) -> SemanticIndex | None:
        """The index, unless the user turned searching by meaning off."""
        return self.index if self.settings().semantic_search else None

    def index_step(self) -> bool:
        index = self.active_index()
        return bool(index and index.step(self.database))

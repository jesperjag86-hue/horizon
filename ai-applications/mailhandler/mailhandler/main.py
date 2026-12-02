"""Run with: uv run mailhandler   (reads .env in this folder, if present)

Starts the mail handler's page (http://localhost:8004) and, in the background,
the fake incoming mail and the mailbox handling."""

from __future__ import annotations

import logging

import uvicorn

from aiapp_core.config import load_env_file

from .config import Rules, Settings
from .web import create_app


def _settings() -> Settings:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    load_env_file()
    return Settings.from_env()


def create():
    """The app, built from the environment (also used by `uvicorn --factory` in `make dev`)."""
    settings = _settings()
    return create_app(settings, Rules.load(settings.routing_file))


def run() -> None:
    settings = _settings()
    uvicorn.run(create_app(settings, Rules.load(settings.routing_file)), host="0.0.0.0", port=settings.port,
                log_level="warning")

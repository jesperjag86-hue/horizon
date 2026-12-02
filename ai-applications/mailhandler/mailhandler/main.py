"""Run with: uv run mailhandler   (reads .env in this folder, if present)

Starts the mail handler's page (http://localhost:8004) and, in the background,
the fake incoming mail and the mailbox handling."""

from __future__ import annotations

import logging

import uvicorn

from aiapp_core.config import load_env_file

from .config import Rules, Settings
from .web import create_app


def run() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    load_env_file()
    settings = Settings.from_env()
    rules = Rules.load(settings.routing_file)
    uvicorn.run(create_app(settings, rules), host="0.0.0.0", port=settings.port, log_level="warning")

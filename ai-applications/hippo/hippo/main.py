"""Run with: uv run hippo   (reads .env in the current folder)"""

import logging

import uvicorn

from aiapp_core import create_app
from aiapp_core.config import Settings, load_env_file

from .spec import SPEC

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
load_env_file()
settings = Settings.from_env(default_port=8002)
app = create_app(SPEC, settings)


def run() -> None:
    uvicorn.run(app, host="0.0.0.0", port=settings.port)

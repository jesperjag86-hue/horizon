"""Helpers for the apps' tests: tiny PDFs, a fake Horizon, test settings."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .config import Settings, User
from .horizon import HttpResponse
from .pdfgen import settle, write_pdf


def make_pdf(path: Path, text: str = "Test document", age_seconds: float = 60, title: str | None = None) -> Path:
    """Writes a minimal one-page PDF showing `text` (and with `title` in its document
    properties, if given), and makes it look settled (older than the settle time)."""
    write_pdf(path, text, title)
    settle(path, age_seconds)
    return path


class FakeHorizon:
    """Records the calls an app sends to Horizon. Set `responses` to make it fail."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self.responses: list[HttpResponse | Exception] = []

    def __call__(self, method: str, url: str, body: dict[str, Any], api_key: str) -> HttpResponse:
        if self.responses:
            r = self.responses.pop(0)
            if isinstance(r, Exception):
                raise r
            if r.status >= 300:
                return r
        self.calls.append((method, url, body))
        return HttpResponse(201 if method == "POST" else 200, "{}")


def make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    values: dict[str, Any] = dict(
        port=8999,
        public_url="http://ai.test",
        data_dir=tmp_path / "data",
        horizon_url="http://horizon.test",
        horizon_api_key="hz_test",
        poll_seconds=0.1,
        reader="dummy",
        claude_model="claude-opus-5-5",
        claude_effort="medium",
        users={"anna@horizon.demo": User("anna@horizon.demo", "Anna Jensen", "demo")},
        session_secret="test-secret",
    )
    values.update(overrides)
    return Settings(**values)

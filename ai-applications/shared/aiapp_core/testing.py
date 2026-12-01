"""Helpers for the apps' tests: tiny PDFs, a fake Horizon, test settings."""

from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

from .config import Settings, User
from .horizon import HttpResponse


def make_pdf(path: Path, text: str = "Test document", age_seconds: float = 60, title: str | None = None) -> Path:
    """Writes a minimal one-page PDF showing `text` (and with `title` in its document
    properties, if given), and makes it look settled (older than the settle time)."""
    stream = f"BT /F1 18 Tf 72 720 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    if title is not None:
        objects.append(b"<< /Title (" + title.encode("latin-1") + b") >>")
    out = b"%PDF-1.4\n"
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    info = f" /Info {len(objects)} 0 R" if title is not None else ""
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R{info} >>\nstartxref\n{xref}\n%%EOF\n".encode()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(out)
    settle(path, age_seconds)
    return path


def settle(path: Path, age_seconds: float = 60) -> None:
    t = time.time() - age_seconds
    os.utime(path, (t, t))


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

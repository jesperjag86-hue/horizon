"""Hands PDFs over to the AI apps: into the app's inbox folder, or by HTTP.

The target for each app is a folder (one machine, Docker Compose with shared
volumes) or an http(s) address of the app's POST /inbox (Kubernetes, where pods
don't share folders). Either way each PDF arrives with its mail note, complete
or not at all (aiapp_core.mailsource.place_in_inbox).
"""

from __future__ import annotations

import json
import secrets
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from aiapp_core.mailsource import place_in_inbox

from .router import Delivery


class DeliveryError(Exception):
    """The AI app could not be reached; the mail is tried again later."""


def _unique(path: Path) -> Path:
    if not path.exists():
        return path
    for i in range(2, 1000):
        candidate = path.with_name(f"{path.stem}-{i}{path.suffix}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"no free name for {path}")


def _multipart(files: list[tuple[str, bytes]], note: dict[str, Any]) -> tuple[bytes, str]:
    boundary = f"----horizon{secrets.token_hex(12)}"
    out = b""
    for name, data in files:
        kind = "text/plain; charset=utf-8" if name.lower().endswith(".txt") else "application/pdf"
        out += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{name}\"\r\n"
                f"Content-Type: {kind}\r\n\r\n").encode() + data + b"\r\n"
    out += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"note\"\r\n"
            f"Content-Type: application/json\r\n\r\n").encode() + json.dumps(note).encode() + b"\r\n"
    out += f"--{boundary}--\r\n".encode()
    return out, f"multipart/form-data; boundary={boundary}"


def is_url(target: str | Path) -> bool:
    return isinstance(target, str) and target.startswith(("http://", "https://"))


def reachable(target: str, timeout: float = 5) -> bool:
    """Checks an app's POST /inbox address by calling its /health first."""
    base = target.rstrip("/").removesuffix("/inbox")
    try:
        with urllib.request.urlopen(f"{base}/health", timeout=timeout) as r:
            return r.status == 200
    except (urllib.error.URLError, OSError):
        return False


def post_to_inbox(url: str, token: str | None, files: list[tuple[str, bytes]], note: dict[str, Any]) -> list[str]:
    body, content_type = _multipart(files, note)
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"Content-Type": content_type, "Authorization": f"Bearer {token or ''}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode()).get("placed", [])
    except urllib.error.HTTPError as e:
        raise DeliveryError(f"{url} refused the PDF: HTTP {e.code} {e.read().decode(errors='replace')[:200]}") from e
    except (urllib.error.URLError, OSError) as e:
        raise DeliveryError(f"{url} could not be reached: {e}") from e


def store(delivery: Delivery, target: str | Path, source: dict[str, Any] | None = None,
          token: str | None = None) -> list[Path]:
    """Hands the PDF(s) of one delivery to the app, with the mail note."""
    files = [(f.name, f.data) for f in delivery.files]
    if is_url(target):
        placed = post_to_inbox(str(target), token, files, source or {})
        return [Path(name) for name in placed]
    return place_in_inbox(Path(target), files, source)

"""Hands PDFs over to the AI apps: writes them into the app's inbox folder."""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Any

from aiapp_core.mailsource import FOLDER_NOTE, note_for_file, write_note

from .router import Delivery


def _unique(path: Path) -> Path:
    if not path.exists():
        return path
    for i in range(2, 1000):
        candidate = path.with_name(f"{path.stem}-{i}{path.suffix}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"no free name for {path}")


def store(delivery: Delivery, inbox: Path, source: dict[str, Any] | None = None) -> list[Path]:
    """Writes the PDF(s) into the app's inbox. Files are written under a hidden
    temporary name and then renamed, so the app never reads half a file.
    HORSE gets one folder with both PDFs; it works out which one is old itself.
    `source` (which mail it came from) is written as a note next to each delivery,
    before the PDF becomes visible: the AI apps only accept PDFs with that note."""
    inbox.mkdir(parents=True, exist_ok=True)
    if delivery.app == "HORSE":
        stem = delivery.files[0].name.lower().removesuffix(".pdf")
        tmp = inbox / f".incoming-{secrets.token_hex(4)}"
        tmp.mkdir()
        for f in delivery.files:
            (tmp / f.name).write_bytes(f.data)
        if source is not None:
            write_note(tmp / FOLDER_NOTE, source)
        final = _unique(inbox / f"mail-{stem}")
        tmp.rename(final)
        return [final]
    written = []
    for f in delivery.files:
        final = _unique(inbox / f.name)
        if source is not None:
            write_note(note_for_file(final), source)  # first the note, then the PDF
        tmp = inbox / f".{final.name}.tmp"
        tmp.write_bytes(f.data)
        tmp.rename(final)
        written.append(final)
    return written

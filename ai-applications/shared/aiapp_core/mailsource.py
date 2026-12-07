"""The note the mail handler leaves with every PDF it delivers to an AI app.

Every PDF an AI app works on must come through the mailbox (plans/mail-handler-plan.md).
The mail handler proves it by writing a small JSON note next to each delivery:

    inbox/<file>.pdf              + inbox/<file>.pdf.mail.json      (HIRO, HIPPO)
    inbox/<folder>/old.pdf, new.pdf + inbox/<folder>/mail.json      (HORSE)

The note says which mail the PDF came from. The AI app keeps it with the task,
shows it on the result page and sends it to Horizon. With MAIL_ONLY=true (the
default) an app rejects any PDF that arrives without a note.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

NOTE_SUFFIX = ".mail.json"  # next to a single PDF
FOLDER_NOTE = "mail.json"  # inside a HORSE folder


def note_for_file(pdf: Path) -> Path:
    return pdf.with_name(pdf.name + NOTE_SUFFIX)


def note_for_folder(folder: Path) -> Path:
    return folder / FOLDER_NOTE


def is_note(path: Path) -> bool:
    return path.name.endswith(NOTE_SUFFIX) or path.name == FOLDER_NOTE


def write_note(path: Path, source: dict[str, Any]) -> None:
    """Writes the note completely or not at all (temporary name, then rename)."""
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(json.dumps(source, ensure_ascii=False, indent=2))
    os.replace(tmp, path)


def read_note(path: Path | None) -> dict[str, Any] | None:
    if path is None or not path.exists():
        return None
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) and data.get("mail_id") else None


def describe(source: dict[str, Any] | None) -> str:
    """'Received by mail from Nordlys Office Supplies <billing@nordlys.test>: "Invoice from …".'"""
    if not source:
        return ""
    sender = source.get("from") or "an unknown sender"
    subject = source.get("subject")
    return f'Received by mail from {sender}' + (f': "{subject}"' if subject else "") + "."


def safe_name(name: str) -> str:
    """A file name without folders or odd characters (names come from mail attachments)."""
    import re

    base = Path(name).name
    cleaned = re.sub(r"[^\w.\-]+", "_", base).strip("._") or "attachment"
    return cleaned if cleaned.lower().endswith((".pdf", ".txt")) else cleaned + ".pdf"


def _unique(path: Path) -> Path:
    if not path.exists():
        return path
    for i in range(2, 1000):
        candidate = path.with_name(f"{path.stem}-{i}{path.suffix}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"no free name for {path}")


def place_in_inbox(inbox: Path, files: list[tuple[str, bytes]], source: dict[str, Any] | None) -> list[Path]:
    """Puts PDF(s) in an app's inbox, the way every delivery must look:
    one PDF + its note, or (two PDFs, HORSE) one folder with both PDFs and the note.
    Everything appears complete or not at all: the note first, then the PDF under a
    temporary name that is renamed; a folder is filled under a hidden name and renamed.
    Used by the mail handler (folder hand-over) and by the apps' POST /inbox (HTTP hand-over)."""
    import secrets

    inbox.mkdir(parents=True, exist_ok=True)
    if len(files) > 1:
        tmp = inbox / f".incoming-{secrets.token_hex(4)}"
        tmp.mkdir()
        for name, data in files:
            (tmp / safe_name(name)).write_bytes(data)
        if source is not None:
            write_note(tmp / FOLDER_NOTE, source)
        stem = safe_name(files[0][0]).lower().removesuffix(".pdf")
        final = _unique(inbox / f"mail-{stem}")
        tmp.rename(final)
        return [final]
    written = []
    for name, data in files:
        final = _unique(inbox / safe_name(name))
        if source is not None:
            write_note(note_for_file(final), source)
        tmp = inbox / f".{final.name}.tmp"
        tmp.write_bytes(data)
        tmp.rename(final)
        written.append(final)
    return written

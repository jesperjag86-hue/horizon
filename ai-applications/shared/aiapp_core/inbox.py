"""Finds new PDFs in the inbox folder.

- One PDF per task (HIRO, HIPPO): drop `something.pdf` into the inbox.
- Two PDFs per task (HORSE): drop a folder with both PDFs into the inbox.
  If the names contain "old" and "new", those decide the order; otherwise the
  file that sorts first by name is the old one (e.g. *_2025.pdf before *_2026.pdf).

A file is only picked up when it has not changed for a few seconds, so a PDF
that is still being copied is never read half-written.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

from .mailsource import is_note, note_for_file, note_for_folder

SETTLE_SECONDS = 3.0


@dataclass
class InboxItem:
    source: Path  # the file, or the folder (HORSE)
    files: list[Path]  # in order: old first for HORSE
    note: Path | None = None  # the mail handler's note, if there is one (see mailsource.py)


def mark_settled(path: Path) -> None:
    """For files known to be complete (the HTTP hand-over writes them whole): no need
    to wait SETTLE_SECONDS before taking them."""
    import os
    import time

    past = time.time() - SETTLE_SECONDS - 1
    for p in [path, *(path.iterdir() if path.is_dir() else [])]:
        os.utime(p, (past, past))


def _settled(paths: list[Path], now: float) -> bool:
    try:
        return all(p.stat().st_size > 0 and now - p.stat().st_mtime >= SETTLE_SECONDS for p in paths)
    except FileNotFoundError:
        return False


TYPE_NAMES = {".pdf": "a PDF", ".txt": "a text file"}


def _is_input(p: Path, types: tuple[str, ...] = (".pdf",)) -> bool:
    return p.is_file() and p.suffix.lower() in types and not p.name.startswith(".")


def _is_pdf(p: Path) -> bool:
    return _is_input(p, (".pdf",))


def order_pair(files: list[Path]) -> list[Path]:
    """Old file first."""
    def rank(p: Path) -> int:
        n = p.stem.lower()
        if "old" in n.split("_") or n.endswith("old") or n.startswith("old"):
            return 0
        if "new" in n.split("_") or n.endswith("new") or n.startswith("new"):
            return 1
        return 2

    ranked = sorted(files, key=lambda p: (rank(p), p.name.lower()))
    if {rank(p) for p in ranked} == {0, 1}:
        return ranked
    return sorted(files, key=lambda p: p.name.lower())


def scan(inbox: Path, files_per_job: int, now: float | None = None,
         types: tuple[str, ...] = (".pdf",)) -> tuple[list[InboxItem], list[tuple[Path, str]]]:
    """Returns (ready items, rejected (path, reason)). `types`: the files the app takes."""
    now = time.time() if now is None else now
    items: list[InboxItem] = []
    rejected: list[tuple[Path, str]] = []
    for entry in sorted(inbox.iterdir(), key=lambda p: p.name):
        if entry.name.startswith("."):
            continue
        if files_per_job == 1:
            if _is_input(entry, types) and _settled([entry], now):
                note = note_for_file(entry)
                items.append(InboxItem(entry, [entry], note if note.exists() else None))
            elif is_note(entry):
                # A note travels with its PDF; one without a PDF is left over.
                pdf = entry.with_name(entry.name.removesuffix(".mail.json"))
                if not pdf.exists() and _settled([entry], now):
                    rejected.append((entry, "a mail note without its PDF"))
            elif entry.is_file() and not _is_input(entry, types) and _settled([entry], now):
                rejected.append((entry, "not " + " or ".join(TYPE_NAMES.get(t, t) for t in types)))
            continue
        # Two PDFs per task: one folder per comparison.
        if entry.is_dir():
            pdfs = [p for p in entry.iterdir() if _is_pdf(p)]
            if len(pdfs) > files_per_job and _settled(pdfs, now):
                rejected.append((entry, f"expected {files_per_job} PDFs, found {len(pdfs)}"))
            elif len(pdfs) == files_per_job and _settled(pdfs, now):
                note = note_for_folder(entry)
                items.append(InboxItem(entry, order_pair(pdfs), note if note.exists() else None))
        elif entry.is_file() and _settled([entry], now):
            rejected.append((entry, f"put the {files_per_job} PDFs to compare in a folder"))
    return items, rejected

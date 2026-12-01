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

SETTLE_SECONDS = 3.0


@dataclass
class InboxItem:
    source: Path  # the file, or the folder (HORSE)
    files: list[Path]  # in order: old first for HORSE


def _settled(paths: list[Path], now: float) -> bool:
    try:
        return all(p.stat().st_size > 0 and now - p.stat().st_mtime >= SETTLE_SECONDS for p in paths)
    except FileNotFoundError:
        return False


def _is_pdf(p: Path) -> bool:
    return p.is_file() and p.suffix.lower() == ".pdf" and not p.name.startswith(".")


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


def scan(inbox: Path, files_per_job: int, now: float | None = None) -> tuple[list[InboxItem], list[tuple[Path, str]]]:
    """Returns (ready items, rejected (path, reason))."""
    now = time.time() if now is None else now
    items: list[InboxItem] = []
    rejected: list[tuple[Path, str]] = []
    for entry in sorted(inbox.iterdir(), key=lambda p: p.name):
        if entry.name.startswith("."):
            continue
        if files_per_job == 1:
            if _is_pdf(entry) and _settled([entry], now):
                items.append(InboxItem(entry, [entry]))
            elif entry.is_file() and not _is_pdf(entry) and _settled([entry], now):
                rejected.append((entry, "not a PDF"))
            continue
        # Two PDFs per task: one folder per comparison.
        if entry.is_dir():
            pdfs = [p for p in entry.iterdir() if _is_pdf(p)]
            if len(pdfs) > files_per_job and _settled(pdfs, now):
                rejected.append((entry, f"expected {files_per_job} PDFs, found {len(pdfs)}"))
            elif len(pdfs) == files_per_job and _settled(pdfs, now):
                items.append(InboxItem(entry, order_pair(pdfs)))
        elif entry.is_file() and _settled([entry], now):
            rejected.append((entry, f"put the {files_per_job} PDFs to compare in a folder"))
    return items, rejected

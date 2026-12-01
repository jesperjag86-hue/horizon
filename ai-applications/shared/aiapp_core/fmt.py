"""Small helpers for summaries and result pages."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path


def money(currency: str | None, amount: float | None) -> str:
    if amount is None:
        return "unknown amount"
    value = f"{amount:,.2f}".removesuffix(".00")
    return f"{currency} {value}" if currency else value


def text(value: object | None) -> str:
    if value is None or value == "" or value == []:
        return "—"
    if isinstance(value, list):
        return "; ".join(str(v) for v in value)
    return str(value)


def seed(files: list[Path]) -> int:
    """A stable number per file name, so the fake reader gives the same answer every time."""
    return int(hashlib.sha256("|".join(f.name for f in files).encode()).hexdigest()[:8], 16)


def words_from_name(path: Path, drop: tuple[str, ...] = ()) -> str:
    """'nordlys_office_invoice_4471.pdf' -> 'Nordlys Office' (dropping numbers and given words)."""
    parts = [p for p in re.split(r"[_\-\s]+", path.stem) if p and not p.isdigit() and p.lower() not in drop]
    return " ".join(p.capitalize() for p in parts) or path.stem


def needs_check(summary: str, issues: list[str], phrase: str) -> str:
    """Adds the agreed phrase when a person must look at the result (integration plan 3.8)."""
    if not issues:
        return summary
    shown = "; ".join(issues[:2]) + ("; …" if len(issues) > 2 else "")
    return f"{summary} {shown.rstrip('.')}. {phrase}"

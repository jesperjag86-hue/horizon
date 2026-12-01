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


STOPWORDS = ("from", "to", "the", "of", "for", "and", "no", "nr", "pdf", "a/s", "aps")


def seed(titles: list[str]) -> int:
    """A stable number per title, so the dummy reader gives the same answer every time."""
    return int(hashlib.sha256("|".join(titles).encode()).hexdigest()[:8], 16)


def words_from_name(title: str | Path, drop: tuple[str, ...] = ()) -> str:
    """'Invoice 4471 from Nordlys Office' or 'nordlys_office_invoice_4471.pdf' -> 'Nordlys Office'
    (dropping numbers, common words and the given words)."""
    text = title.stem if isinstance(title, Path) else re.sub(r"\.pdf$", "", title, flags=re.I)
    parts = [
        p for p in re.split(r"[_\-\s:#,.()]+", text)
        if len(p) > 1 and not any(c.isdigit() for c in p) and p.lower() not in drop + STOPWORDS
    ]
    return " ".join(p if p.isupper() and len(p) > 1 else p.capitalize() for p in parts) or text.strip()


def first_number(title: str) -> str | None:
    """'Invoice 4471 from Nordlys' -> '4471'; 'CN-118' -> 'CN-118'."""
    m = re.search(r"[A-Za-z]{0,3}-?\d[\w-]*", title)
    return m.group(0) if m else None


def needs_check(summary: str, issues: list[str], phrase: str) -> str:
    """Adds the agreed phrase when a person must look at the result (integration plan 3.8)."""
    if not issues:
        return summary
    shown = "; ".join(issues[:2]) + ("; …" if len(issues) > 2 else "")
    return f"{summary} {shown.rstrip('.')}. {phrase}"

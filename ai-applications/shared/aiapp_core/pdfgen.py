"""Writes small PDFs: sample documents for demo mode, and test files."""

from __future__ import annotations

import os
import time
from pathlib import Path


def _pdf_string(value: str) -> bytes:
    # PDF literal string: escape backslashes and parentheses; keep Latin-1 characters.
    escaped = value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    return escaped.encode("latin-1", errors="replace")


def _wrap(text: str, width: int = 88) -> list[str]:
    lines: list[str] = []
    for para in text.splitlines() or [""]:
        words, line = para.split(), ""
        for w in words:
            if line and len(line) + 1 + len(w) > width:
                lines.append(line)
                line = w
            else:
                line = f"{line} {w}".strip()
        lines.append(line)
    return lines


def write_pdf(path: Path, text: str, title: str | None = None) -> Path:
    """Writes a minimal one-page PDF showing `text`, with `title` in its document properties.
    A one-line text is shown large; a longer one (e.g. a mail) is wrapped in a smaller font."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(pdf_bytes(text, title))
    return path


def pdf_bytes(text: str, title: str | None = None) -> bytes:
    """The PDF write_pdf writes, as bytes."""
    if "\n" not in text and len(text) <= 60:
        stream = b"BT /F1 18 Tf 72 720 Td (" + _pdf_string(text) + b") Tj ET"
    else:
        body = b"".join(b"(" + _pdf_string(line) + b") Tj T* " for line in _wrap(text)[:55])
        stream = b"BT /F1 11 Tf 14 TL 60 740 Td " + body + b"ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    if title is not None:
        objects.append(b"<< /Title (" + _pdf_string(title) + b") >>")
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
    return out




def settle(path: Path, age_seconds: float = 60) -> None:
    """Backdates the file, so the inbox picks it up at once."""
    t = time.time() - age_seconds
    os.utime(path, (t, t))

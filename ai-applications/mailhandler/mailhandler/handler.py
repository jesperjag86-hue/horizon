"""Handles the dev mailbox: route each mail, store the PDFs in the AI apps' inboxes, file the mail."""

from __future__ import annotations

import json
import logging
import secrets
import shutil
from dataclasses import dataclass
from datetime import UTC, datetime
from email import policy
from email.parser import BytesParser
from pathlib import Path

from .config import Rules, Settings
from .router import Decision, Delivery, route

log = logging.getLogger("mailhandler")


def _unique(path: Path) -> Path:
    if not path.exists():
        return path
    for i in range(2, 1000):
        candidate = path.with_name(f"{path.stem}-{i}{path.suffix}")
        if not candidate.exists():
            return candidate
    raise RuntimeError(f"no free name for {path}")


def store(delivery: Delivery, inbox: Path) -> list[Path]:
    """Writes the PDF(s) into the app's inbox. Files are written under a hidden
    temporary name and then renamed, so the app never reads half a file.
    HORSE gets one folder with both PDFs; it works out which one is old itself."""
    inbox.mkdir(parents=True, exist_ok=True)
    if delivery.app == "HORSE":
        stem = delivery.files[0].name.lower().removesuffix(".pdf")
        tmp = inbox / f".incoming-{secrets.token_hex(4)}"
        tmp.mkdir()
        for f in delivery.files:
            (tmp / f.name).write_bytes(f.data)
        final = _unique(inbox / f"mail-{stem}")
        tmp.rename(final)
        return [final]
    written = []
    for f in delivery.files:
        final = _unique(inbox / f.name)
        tmp = inbox / f".{final.name}.tmp"
        tmp.write_bytes(f.data)
        tmp.rename(final)
        written.append(final)
    return written


@dataclass
class Handled:
    mail: str
    subject: str
    sender: str
    decision: Decision
    stored: list[str]


def handle_one(path: Path, settings: Settings, rules: Rules) -> Handled:
    msg = BytesParser(policy=policy.default).parse(path.open("rb"))
    decision = route(msg, rules)
    stored: list[str] = []
    for d in decision.deliveries:
        stored += [str(p) for p in store(d, settings.inboxes[d.app])]
    folder = {"routed": "processed", "needs-routing": "needs-routing", "rejected": "rejected"}[decision.outcome]
    shutil.move(str(path), _unique(settings.mailbox_dir / folder / path.name))

    handled = Handled(path.name, msg.get("Subject", ""), msg.get("From", ""), decision, stored)
    # One line per mail: the numbers the plan wants to measure (share routed automatically, etc.)
    with (settings.mailbox_dir / "routing-log.jsonl").open("a") as f:
        f.write(json.dumps({
            "at": datetime.now(UTC).isoformat(timespec="seconds"),
            "mail": handled.mail,
            "from": handled.sender,
            "subject": handled.subject,
            "outcome": decision.outcome,
            "reason": decision.reason,
            "apps": [d.app for d in decision.deliveries],
            "files": [Path(p).name for p in stored],
        }, ensure_ascii=False) + "\n")
    return handled


def handle_mailbox(settings: Settings, rules: Rules) -> list[Handled]:
    """Handles every complete .eml in the mailbox's new/ folder, oldest first."""
    done = []
    mails = sorted((p for p in settings.new_dir.glob("*.eml") if not p.name.startswith(".")), key=lambda p: p.stat().st_mtime)
    for path in mails:
        try:
            h = handle_one(path, settings, rules)
        except Exception:
            log.exception("Could not handle %s; moving it to needs-routing", path.name)
            shutil.move(str(path), _unique(settings.mailbox_dir / "needs-routing" / path.name))
            continue
        d = h.decision
        if d.outcome == "routed":
            apps = ", ".join(f"{x.app} ({' + '.join(f.name for f in x.files)})" for x in d.deliveries)
            log.info("%s → %s  [%s]", h.subject, apps, d.reason)
        else:
            log.warning("%s → %s: %s", h.subject, d.outcome.upper(), d.reason)
        done.append(h)
    return done

"""The mail handler: mailbox → routing → the AI apps' inboxes, with a record of
every mail, and "Needs routing" tasks in Horizon for mails it can't route."""

from __future__ import annotations

import json
import logging
import shutil
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from pathlib import Path
from typing import Any

from aiapp_core.db import Database
from aiapp_core.horizon import Horizon, Sender, urllib_sender

from .config import Rules, Settings
from .handler import DeliveryError, _unique, is_url, reachable, store
from .router import Decision, Delivery, old_first, pdf_attachments, route

log = logging.getLogger("mailhandler")

SCHEMA = """
CREATE TABLE IF NOT EXISTS mails (
  id          TEXT PRIMARY KEY,            -- the .eml file name without .eml
  received_at TEXT NOT NULL,
  sender      TEXT,
  recipient   TEXT,
  subject     TEXT,
  attachments TEXT NOT NULL,               -- JSON list of PDF names
  status      TEXT NOT NULL,               -- processing | routed | needs-routing | rejected | routed-by-hand | dismissed
  reason      TEXT,
  apps        TEXT NOT NULL DEFAULT '[]',  -- JSON list of apps it went to
  file        TEXT NOT NULL,               -- where the .eml is now
  handled_by  TEXT,
  handled_at  TEXT
);
"""

NEEDS_ROUTING_RESULT = "The mail handler could not tell which AI app this mail is for. Open it and pick HIRO, HIPPO or HORSE."


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


@dataclass
class Mail:
    id: str
    received_at: str
    sender: str
    recipient: str
    subject: str
    attachments: list[str]
    status: str
    reason: str
    apps: list[str]
    file: str
    handled_by: str | None
    handled_at: str | None

    @property
    def external_id(self) -> str:
        return f"mail-{self.id}"

    @classmethod
    def from_row(cls, r: sqlite3.Row) -> "Mail":
        return cls(r["id"], r["received_at"], r["sender"] or "", r["recipient"] or "", r["subject"] or "",
                   json.loads(r["attachments"]), r["status"], r["reason"] or "", json.loads(r["apps"]),
                   r["file"], r["handled_by"], r["handled_at"])


class MailHandler:
    def __init__(self, settings: Settings, rules: Rules, sender: Sender = urllib_sender):
        self.settings = settings
        self.rules = rules
        settings.ensure_dirs()
        self.db = Database(settings.db_path)  # also holds the Horizon outbox
        with self.db.conn() as c:
            c.executescript(SCHEMA)
        self.horizon = Horizon(self.db, settings.horizon_url, settings.horizon_api_key, sender)

    # ---- reading the mailbox ----
    def handle_mailbox(self, now: datetime | None = None) -> list[Mail]:
        """New mails first show as "Processing"; after settings.processing_seconds
        they are routed and moved, oldest first. Returns the mails handled now."""
        now = now or datetime.now(UTC)
        handled = []
        new = sorted((p for p in self.settings.new_dir.glob("*.eml") if not p.name.startswith(".")),
                     key=lambda p: p.stat().st_mtime)
        for path in new:
            mail = self.get(path.stem)
            if mail is None:
                mail = self._start_processing(path, now)
            if mail.status == "processing":
                started = datetime.fromisoformat(mail.received_at)
                if (now - started).total_seconds() < self.settings.processing_seconds:
                    continue  # still "processing" on the mailbox page
            try:
                handled.append(self.handle_one(path))
            except DeliveryError as e:
                # An AI app is not reachable: the mail stays "Running" and is tried again.
                log.warning("Could not hand %s over yet (%s); will try again", path.name, e)
            except Exception:
                log.exception("Could not handle %s; moving it to needs-routing", path.name)
                dest = _unique(self.settings.mailbox_dir / "needs-routing" / path.name)
                shutil.move(str(path), dest)
                handled.append(self._record(path.stem, None, Decision("needs-routing", "could not read the mail"), dest))
        self.horizon.flush()
        return handled

    def _start_processing(self, path: Path, now: datetime) -> Mail:
        """Records a new mail as "Processing", so it shows on the mailbox page right away."""
        try:
            msg: EmailMessage | None = BytesParser(policy=policy.default).parse(path.open("rb"))
        except Exception:
            msg = None
        pdfs = [a.name for a in pdf_attachments(msg)] if msg is not None else []
        with self.db.conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO mails (id, received_at, sender, recipient, subject, attachments, status, reason, file) "
                "VALUES (?,?,?,?,?,?, 'processing', 'reading the mail and choosing the AI app', ?)",
                (path.stem, now.isoformat(timespec="seconds"), (msg or {}).get("From", "") if msg is not None else "",
                 (msg or {}).get("To", "") if msg is not None else "",
                 msg.get("Subject", "") if msg is not None else "(unreadable mail)", json.dumps(pdfs), str(path)),
            )
        log.info("Processing: %s", msg.get("Subject", "") if msg is not None else path.name)
        return self.get(path.stem)  # type: ignore[return-value]

    def _source(self, mail_id: str, msg: EmailMessage) -> dict[str, Any]:
        """The note that goes with every PDF handed to an AI app (aiapp_core.mailsource)."""
        mail = self.get(mail_id)
        return {
            "mail_id": mail_id,
            "from": msg.get("From", ""),
            "subject": msg.get("Subject", ""),
            "received_at": mail.received_at if mail else now_iso(),
            "url": f"{self.settings.public_url}/mails/{mail_id}",
        }

    def handle_one(self, path: Path) -> Mail:
        msg = BytesParser(policy=policy.default).parse(path.open("rb"))
        decision = route(msg, self.rules)
        source = self._source(path.stem, msg)
        self._check_reachable(decision.deliveries)
        stored: list[str] = []
        for d in decision.deliveries:
            stored += [p.name for p in store(d, self.settings.inboxes[d.app], source, self.settings.inbox_token)]
        folder = {"routed": "processed", "needs-routing": "needs-routing", "rejected": "rejected"}[decision.outcome]
        dest = _unique(self.settings.mailbox_dir / folder / path.name)
        shutil.move(str(path), dest)
        mail = self._record(path.stem, msg, decision, dest)
        self._log(mail, stored)

        if decision.outcome == "routed":
            apps = ", ".join(f"{x.app} ({' + '.join(f.name for f in x.files)})" for x in decision.deliveries)
            log.info("%s → %s  [%s]", mail.subject, apps, decision.reason)
        else:
            log.warning("%s → %s: %s", mail.subject, decision.outcome.upper(), decision.reason)
        if decision.outcome == "needs-routing":
            self._report_needs_routing(mail)
        return mail

    def _check_reachable(self, deliveries: list[Delivery]) -> None:
        """Before handing anything over by HTTP: every app this mail goes to must be up,
        so a mail is never half delivered."""
        for app in {d.app for d in deliveries}:
            target = self.settings.inboxes[app]
            if is_url(target) and not reachable(str(target)):
                raise DeliveryError(f"{app} ({target}) is not reachable")

    def _record(self, mail_id: str, msg: EmailMessage | None, decision: Decision, file: Path) -> Mail:
        pdfs = [a.name for a in pdf_attachments(msg)] if msg is not None else []
        with self.db.conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO mails (id, received_at, sender, recipient, subject, attachments, status, reason, apps, file) "
                "VALUES (?, COALESCE((SELECT received_at FROM mails WHERE id = ?), ?), ?,?,?,?,?,?,?,?)",
                (mail_id, mail_id, now_iso(), (msg or {}).get("From", ""), (msg or {}).get("To", ""),
                 (msg or {}).get("Subject", "") if msg is not None else "(unreadable mail)", json.dumps(pdfs),
                 decision.outcome, decision.reason, json.dumps([d.app for d in decision.deliveries]), str(file)),
            )
        return self.get(mail_id)  # type: ignore[return-value]

    def _log(self, mail: Mail, stored: list[str]) -> None:
        # One line per decision: the numbers the plan wants to measure.
        with (self.settings.mailbox_dir / "routing-log.jsonl").open("a") as f:
            f.write(json.dumps({
                "at": now_iso(), "mail": mail.id, "from": mail.sender, "subject": mail.subject,
                "outcome": mail.status, "reason": mail.reason, "apps": mail.apps, "files": stored,
                "by": mail.handled_by,
            }, ensure_ascii=False) + "\n")

    # ---- "Needs routing": a task in Horizon, handled on this app's page ----
    def _report_needs_routing(self, mail: Mail) -> None:
        files = ", ".join(mail.attachments) or "no PDF attachments"
        self.db.enqueue("POST", "/api/v1/tasks", {
            "externalId": mail.external_id,
            "title": mail.subject or "(no subject)",
            "description": f"Mail from {mail.sender}. Attachments: {files}. Reason: {mail.reason}.",
            "status": "READY",
            "result": NEEDS_ROUTING_RESULT,
            "resultUrl": f"{self.settings.public_url}/mails/{mail.id}",
        })

    def route_by_hand(self, mail_id: str, app: str | None, email: str) -> Mail:
        """A person picked the app (or app=None: not relevant). Hands the PDFs over and completes the Horizon task."""
        mail = self.get(mail_id)
        if mail is None or mail.status != "needs-routing":
            raise ValueError("This mail is not waiting to be routed")
        msg = BytesParser(policy=policy.default).parse(Path(mail.file).open("rb"))
        pdfs = pdf_attachments(msg)
        if app is None:
            status, deliveries = "dismissed", []
            dest = _unique(self.settings.mailbox_dir / "rejected" / Path(mail.file).name)
        else:
            if not pdfs:
                raise ValueError("The mail has no PDF attachments to hand over")
            if app == "HORSE":
                if len(pdfs) != 2:
                    raise ValueError("HORSE compares two PDFs; this mail has " + str(len(pdfs)))
                deliveries = [Delivery("HORSE", old_first(pdfs))]
            else:
                deliveries = [Delivery(app, [p]) for p in pdfs]
            status = "routed-by-hand"
            dest = _unique(self.settings.mailbox_dir / "processed" / Path(mail.file).name)
        source = self._source(mail_id, msg)
        try:
            self._check_reachable(deliveries)
        except DeliveryError as e:
            raise ValueError(str(e)) from e
        stored: list[str] = []
        for d in deliveries:
            stored += [p.name for p in store(d, self.settings.inboxes[d.app], source, self.settings.inbox_token)]
        shutil.move(mail.file, dest)
        with self.db.conn() as c:
            c.execute("UPDATE mails SET status=?, apps=?, file=?, handled_by=?, handled_at=?, reason=? WHERE id=?",
                      (status, json.dumps([d.app for d in deliveries]), str(dest), email, now_iso(),
                       f"{'routed to ' + app if app else 'marked not relevant'} by {email}", mail_id))
        mail = self.get(mail_id)  # type: ignore[assignment]
        self._log(mail, stored)
        self.horizon.task_stored(mail.external_id, email)
        log.info("%s → %s by hand (%s)", mail.subject, app or "not relevant", email)
        return mail

    # ---- reading ----
    def get(self, mail_id: str) -> Mail | None:
        with self.db.conn() as c:
            row = c.execute("SELECT * FROM mails WHERE id = ?", (mail_id,)).fetchone()
        return Mail.from_row(row) if row else None

    def list(self, limit: int = 200) -> list[Mail]:
        with self.db.conn() as c:
            rows = c.execute("SELECT * FROM mails ORDER BY received_at DESC, rowid DESC LIMIT ?", (limit,)).fetchall()
        return [Mail.from_row(r) for r in rows]

    def stats(self) -> dict[str, Any]:
        with self.db.conn() as c:
            rows = c.execute("SELECT status, COUNT(*) n FROM mails GROUP BY status").fetchall()
        counts = {r["status"]: r["n"] for r in rows}
        accepted = sum(v for k, v in counts.items() if k not in ("rejected", "processing"))
        auto = counts.get("routed", 0)
        return {
            "total": sum(counts.values()),
            "processing": counts.get("processing", 0),
            "routed": auto,
            "needs_routing": counts.get("needs-routing", 0),
            "by_hand": counts.get("routed-by-hand", 0) + counts.get("dismissed", 0),
            "rejected": counts.get("rejected", 0),
            "auto_share": round(100 * auto / accepted) if accepted else None,
        }

    # ---- demo reset ----
    def reset(self) -> None:
        with self.db.conn() as c:
            c.execute("DELETE FROM mails")
        self.db.reset_all()
        for name in ("new", "processed", "needs-routing", "rejected"):
            shutil.rmtree(self.settings.mailbox_dir / name, ignore_errors=True)
        (self.settings.mailbox_dir / "routing-log.jsonl").unlink(missing_ok=True)
        self.settings.ensure_dirs()

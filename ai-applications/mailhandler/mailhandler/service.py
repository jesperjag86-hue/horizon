"""The mail handler: mailbox → routing → the AI apps' inboxes, with a record of
every mail. Each mail is a task in Horizon from the moment it arrives:
  RECEIVED (Mailbox) → PROCESSING → routed: the AI app that gets the PDF takes the
  card over (Staging → Running → Ready); or FAILED (needs routing, or rejected)
  until a person routes it (again: the AI app takes the card over) or dismisses it."""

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
from .router import Decision, Delivery, old_first, pdf_attachments, question_text, route

log = logging.getLogger("mailhandler")

SCHEMA = """
CREATE TABLE IF NOT EXISTS mails (
  id          TEXT PRIMARY KEY,            -- the .eml file name without .eml
  received_at TEXT NOT NULL,
  sender      TEXT,
  recipient   TEXT,
  subject     TEXT,
  attachments TEXT NOT NULL,               -- JSON list of PDF names
  status      TEXT NOT NULL,               -- received | processing | routed | needs-routing | rejected | routed-by-hand | dismissed
  reason      TEXT,
  apps        TEXT NOT NULL DEFAULT '[]',  -- JSON list of apps it went to
  file        TEXT NOT NULL,               -- where the .eml is now
  handled_by  TEXT,
  handled_at  TEXT,
  processing_at TEXT                       -- when the mail handler picked it up
);
"""

NEEDS_ROUTING_RESULT = "The mail handler could not tell which AI app this mail is for. Open it and pick HIRO, HIPPO or HORSE."
REJECTED_RESULT = "Rejected: {reason}. Open the mail to check it and dismiss it."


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
    processing_at: str | None = None

    @property
    def external_id(self) -> str:
        return f"mail-{self.id}"

    @classmethod
    def from_row(cls, r: sqlite3.Row) -> "Mail":
        return cls(r["id"], r["received_at"], r["sender"] or "", r["recipient"] or "", r["subject"] or "",
                   json.loads(r["attachments"]), r["status"], r["reason"] or "", json.loads(r["apps"]),
                   r["file"], r["handled_by"], r["handled_at"], r["processing_at"])


class MailHandler:
    def __init__(self, settings: Settings, rules: Rules, sender: Sender = urllib_sender):
        self.settings = settings
        self.rules = rules
        settings.ensure_dirs()
        self.db = Database(settings.db_path)  # also holds the Horizon outbox
        with self.db.conn() as c:
            c.executescript(SCHEMA)
            if "processing_at" not in {r["name"] for r in c.execute("PRAGMA table_info(mails)")}:
                c.execute("ALTER TABLE mails ADD COLUMN processing_at TEXT")  # databases from before
        self.horizon = Horizon(self.db, settings.horizon_url, settings.horizon_api_key, sender)

    # ---- reading the mailbox ----
    def handle_mailbox(self, now: datetime | None = None) -> list[Mail]:
        """One mail at a time, oldest first: a new mail is "received" (in the mailbox)
        for at least settings.pickup_seconds and until the mail before it is done; then
        "processing" for settings.processing_seconds; then routed and moved.
        Returns the mails handled now."""
        now = now or datetime.now(UTC)
        handled = []
        new = sorted((p for p in self.settings.new_dir.glob("*.eml") if not p.name.startswith(".")),
                     key=lambda p: (p.stat().st_mtime, p.name))
        # Every new mail shows in the Mailbox at once, even while the handler is busy...
        mails = [(path, self.get(path.stem) or self._receive(path, now)) for path in new]
        # ...and the handler works on them one at a time, oldest first.
        for path, mail in mails:
            if mail.status == "received":
                waited = (now - datetime.fromisoformat(mail.received_at)).total_seconds()
                if waited < self.settings.pickup_seconds:
                    break  # still in the mailbox, and so are the mails after it
                mail = self._start_processing(mail, now)
            if mail.status == "processing":
                busy = (now - datetime.fromisoformat(mail.processing_at or mail.received_at)).total_seconds()
                if busy < self.settings.processing_seconds:
                    break  # the mail handler is busy with this mail; the others wait
            try:
                handled.append(self.handle_one(path))
            except DeliveryError as e:
                # An AI app is not reachable: the mail stays "processing" and is tried again.
                log.warning("Could not hand %s over yet (%s); will try again", path.name, e)
                break
            except Exception:
                log.exception("Could not handle %s; moving it to needs-routing", path.name)
                dest = _unique(self.settings.mailbox_dir / "needs-routing" / path.name)
                shutil.move(str(path), dest)
                mail = self._record(path.stem, None, Decision("needs-routing", "could not read the mail"), dest)
                self._report_outcome(mail, [])
                handled.append(mail)
        self.horizon.flush()
        return handled

    def _receive(self, path: Path, now: datetime) -> Mail:
        """Records a new mail as "received" and reports it to Horizon (the Mailbox column)."""
        try:
            msg: EmailMessage | None = BytesParser(policy=policy.default).parse(path.open("rb"))
        except Exception:
            msg = None
        pdfs = [a.name for a in pdf_attachments(msg)] if msg is not None else []
        with self.db.conn() as c:
            c.execute(
                "INSERT OR REPLACE INTO mails (id, received_at, sender, recipient, subject, attachments, status, reason, file) "
                "VALUES (?,?,?,?,?,?, 'received', 'waiting in the mailbox', ?)",
                (path.stem, now.isoformat(timespec="seconds"), (msg or {}).get("From", "") if msg is not None else "",
                 (msg or {}).get("To", "") if msg is not None else "",
                 msg.get("Subject", "") if msg is not None else "(unreadable mail)", json.dumps(pdfs), str(path)),
            )
        log.info("Received: %s", msg.get("Subject", "") if msg is not None else path.name)
        mail: Mail = self.get(path.stem)  # type: ignore[assignment]
        files = ", ".join(mail.attachments) or "no PDF attachments"
        self.db.enqueue("POST", "/api/v1/tasks", {
            "externalId": mail.external_id,
            "title": mail.subject or "(no subject)",
            "description": f"Mail from {mail.sender}. Attachments: {files}.",
            "status": "RECEIVED",
            "resultUrl": f"{self.settings.public_url}/mails/{mail.id}",
        })
        return mail

    def _start_processing(self, mail: Mail, now: datetime) -> Mail:
        """The mail handler picks the mail up: reading it and choosing the AI app."""
        with self.db.conn() as c:
            c.execute("UPDATE mails SET status='processing', reason='reading the mail and choosing the AI app', "
                      "processing_at=? WHERE id=?", (now.isoformat(timespec="seconds"), mail.id))
        self.db.enqueue("PATCH", f"/api/v1/tasks/{mail.external_id}", {"status": "PROCESSING"})
        return self.get(mail.id)  # type: ignore[return-value]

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
        self._report_outcome(mail, decision.deliveries)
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

    # ---- the outcome in Horizon ----
    def _report_outcome(self, mail: Mail, deliveries: list[Delivery]) -> None:
        """Routed: nothing to send. The card stays in Processing until the AI app that
        got the PDF takes it over (its task names this mail), so every task starts in
        the Mailbox. Needs routing or rejected: the card goes to Failure until a person
        handles it here."""
        path = f"/api/v1/tasks/{mail.external_id}"
        if mail.status == "needs-routing":
            self.db.enqueue("PATCH", path, {"status": "FAILED", "result": NEEDS_ROUTING_RESULT})
        elif mail.status == "rejected":
            self.db.enqueue("PATCH", path, {"status": "FAILED", "result": REJECTED_RESULT.format(reason=mail.reason)})

    # ---- handled by a person on this app's page ----

    def route_by_hand(self, mail_id: str, app: str | None, email: str) -> Mail:
        """A person picked the app (or app=None: not relevant / dismiss a rejected mail).
        Hands the PDFs over and completes the Horizon task."""
        mail = self.get(mail_id)
        if mail is None or mail.status not in ("needs-routing", "rejected"):
            raise ValueError("This mail is not waiting for a person")
        if mail.status == "rejected" and app is not None:
            raise ValueError("A rejected mail can only be dismissed")
        msg = BytesParser(policy=policy.default).parse(Path(mail.file).open("rb"))
        pdfs = pdf_attachments(msg)
        if app is None:
            status, deliveries = "dismissed", []
            dest = _unique(self.settings.mailbox_dir / "rejected" / Path(mail.file).name)
        elif app == "HARE":
            deliveries = [Delivery("HARE", [question_text(msg)])]  # the mail itself is the question, as text
            status = "routed-by-hand"
            dest = _unique(self.settings.mailbox_dir / "processed" / Path(mail.file).name)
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
        if app is None:
            self.horizon.task_stored(mail.external_id, email)  # dismissed: the card is completed
        # else: the AI app takes the card over, from Failure on to Staging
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
        accepted = sum(v for k, v in counts.items() if k not in ("rejected", "processing", "received"))
        auto = counts.get("routed", 0)
        return {
            "total": sum(counts.values()),
            "processing": counts.get("processing", 0) + counts.get("received", 0),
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

"""Reports tasks to Horizon (see plans/ai-app-integration-plan.md).

Every call is first written to the outbox table and then sent in order.
If Horizon is down, the app keeps working and the calls are sent later:
the employee's work never waits for Horizon.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Callable
from urllib.parse import quote

from .db import Database, now_iso

log = logging.getLogger("aiapp.horizon")

# Wait before retry number 1, 2, 3, ... (then the last value).
BACKOFF_SECONDS = [5, 15, 30, 60]


@dataclass
class HttpResponse:
    status: int
    body: str


Sender = Callable[[str, str, dict[str, Any], str], HttpResponse]


def urllib_sender(method: str, url: str, body: dict[str, Any], api_key: str) -> HttpResponse:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        method=method,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return HttpResponse(resp.status, resp.read().decode())
    except urllib.error.HTTPError as e:
        return HttpResponse(e.code, e.read().decode(errors="replace"))


class Horizon:
    def __init__(self, db: Database, base_url: str | None, api_key: str | None, sender: Sender = urllib_sender):
        self.db = db
        self.base_url = base_url
        self.api_key = api_key
        self.sender = sender

    @property
    def configured(self) -> bool:
        return bool(self.base_url and self.api_key)

    # ---- the calls from the integration plan ----
    def task_started(self, external_id: str, title: str, description: str, mail_id: str | None = None) -> None:
        """The PDF has arrived: the task shows in Horizon's Staging column until reading starts.
        With mail_id, Horizon moves the mail's own card on (every task starts in the Mailbox)."""
        body = {"externalId": external_id, "title": title, "description": description, "status": "STAGED"}
        if mail_id:
            body["mailTask"] = f"mail-{mail_id}"
        self.db.enqueue("POST", "/api/v1/tasks", body)

    def task_running(self, external_id: str) -> None:
        """Reading has started: the task moves to Running."""
        self.db.enqueue("PATCH", f"/api/v1/tasks/{quote(external_id, safe='')}", {"status": "RUNNING"})

    def task_ready(self, external_id: str, result: str, result_url: str) -> None:
        self.db.enqueue(
            "PATCH", f"/api/v1/tasks/{quote(external_id, safe='')}",
            {"status": "READY", "result": result, "resultUrl": result_url},
        )

    def task_stored(self, external_id: str, completed_by: str) -> None:
        self.db.enqueue(
            "PATCH", f"/api/v1/tasks/{quote(external_id, safe='')}",
            {"status": "DONE", "completedBy": completed_by},
        )

    # ---- sending ----
    def flush(self, now: datetime | None = None) -> None:
        """Sends pending calls in order. Stops at the first call that must wait,
        so a PATCH is never sent before the POST that creates the task."""
        if not self.configured:
            return
        now = now or datetime.now(UTC)
        for row in self.db.pending_outbox():
            if row["next_attempt_at"] and datetime.fromisoformat(row["next_attempt_at"]) > now:
                return
            attempts = row["attempts"] + 1
            body = json.loads(row["body"])
            try:
                resp = self.sender(row["method"], f"{self.base_url}{row['path']}", body, self.api_key or "")
            except Exception as e:  # network error, timeout, Horizon down
                self._retry_later(row, attempts, f"{type(e).__name__}: {e}", now)
                return

            if 200 <= resp.status < 300 or (resp.status == 409 and body.get("status") == "DONE"):
                # 409 on DONE: the task is already completed - nothing left to do.
                self.db.outbox_result(row["id"], "sent", attempts, None, None)
            elif resp.status in (401, 408, 429) or resp.status >= 500:
                # 401: the API key may have been regenerated - keep the call until it is fixed.
                self._retry_later(row, attempts, f"HTTP {resp.status}: {resp.body[:300]}", now)
                return
            else:
                # 400, 404, other 409: retrying the same call cannot succeed.
                log.error("Horizon refused %s %s: HTTP %s %s", row["method"], row["path"], resp.status, resp.body[:300])
                self.db.outbox_result(row["id"], "failed", attempts, f"HTTP {resp.status}: {resp.body[:300]}", None)

    def retry_now(self) -> None:
        """Horizon is reachable again (it just called us): stop waiting and resend."""
        self.db.clear_retry_waits()

    def _retry_later(self, row: Any, attempts: int, error: str, now: datetime) -> None:
        wait = BACKOFF_SECONDS[min(attempts - 1, len(BACKOFF_SECONDS) - 1)]
        log.warning("Horizon call %s %s failed (%s); retrying in %ss", row["method"], row["path"], error, wait)
        self.db.outbox_result(
            row["id"], "pending", attempts, error, (now + timedelta(seconds=wait)).isoformat(timespec="seconds")
        )


__all__ = ["Horizon", "HttpResponse", "Sender", "BACKOFF_SECONDS", "now_iso"]

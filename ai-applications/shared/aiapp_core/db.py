"""SQLite storage for one AI application: jobs, stored results, Horizon outbox."""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id     TEXT NOT NULL UNIQUE,      -- the id Horizon knows the task by
  title           TEXT NOT NULL,             -- file name(s), shown in Horizon
  files           TEXT NOT NULL,             -- JSON list of stored PDF paths
  task            TEXT NOT NULL,             -- what the app is asked to do
  status          TEXT NOT NULL,             -- RUNNING | READY | STORED
  result          TEXT,                      -- short summary, sent to Horizon
  data            TEXT,                      -- JSON of the extracted data
  error           TEXT,                      -- why reading failed, if it did
  reader          TEXT,                      -- claude | dummy
  created_at      TEXT NOT NULL,
  ready_at        TEXT,
  stored_at       TEXT,
  stored_by_email TEXT,
  stored_by_name  TEXT,
  source          TEXT                       -- JSON: the mail it came from (mailsource.py)
);

-- Stand-in for the system the result is stored in (finance system,
-- administrative tool, policy). Replace store_result() to connect the real one.
CREATE TABLE IF NOT EXISTS stored_results (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT NOT NULL,
  target      TEXT NOT NULL,
  data        TEXT,
  result      TEXT,
  stored_at   TEXT NOT NULL,
  stored_by   TEXT NOT NULL
);

-- Calls to Horizon waiting to be sent, in order (see horizon.py).
CREATE TABLE IF NOT EXISTS outbox (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  method          TEXT NOT NULL,
  path            TEXT NOT NULL,
  body            TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_error      TEXT,
  state           TEXT NOT NULL DEFAULT 'pending'   -- pending | sent | failed
);
"""


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


@dataclass
class Job:
    id: int
    external_id: str
    title: str
    files: list[str]
    task: str
    status: str
    result: str | None
    data: dict[str, Any] | None
    error: str | None
    reader: str | None
    created_at: str
    ready_at: str | None
    stored_at: str | None
    stored_by_email: str | None
    stored_by_name: str | None
    source: dict[str, Any] | None = None

    @classmethod
    def from_row(cls, r: sqlite3.Row) -> "Job":
        return cls(
            id=r["id"],
            external_id=r["external_id"],
            title=r["title"],
            files=json.loads(r["files"]),
            task=r["task"],
            status=r["status"],
            result=r["result"],
            data=json.loads(r["data"]) if r["data"] else None,
            error=r["error"],
            reader=r["reader"],
            created_at=r["created_at"],
            ready_at=r["ready_at"],
            stored_at=r["stored_at"],
            stored_by_email=r["stored_by_email"],
            stored_by_name=r["stored_by_name"],
            source=json.loads(r["source"]) if r["source"] else None,
        )


class Database:
    def __init__(self, path: Path):
        self.path = path
        self._lock = threading.Lock()
        with self.conn() as c:
            c.executescript(SCHEMA)
            try:  # databases created before jobs had a source
                c.execute("ALTER TABLE jobs ADD COLUMN source TEXT")
            except sqlite3.OperationalError:
                pass

    @contextmanager
    def conn(self) -> Iterator[sqlite3.Connection]:
        # One short-lived connection per operation; the lock keeps the worker
        # thread and web requests from writing at the same time.
        with self._lock:
            c = sqlite3.connect(self.path, timeout=10)
            c.row_factory = sqlite3.Row
            try:
                yield c
                c.commit()
            finally:
                c.close()

    # ---- jobs ----
    def create_job(
        self, external_id: str, title: str, files: list[str], task: str, source: dict[str, Any] | None = None
    ) -> Job:
        with self.conn() as c:
            c.execute(
                "INSERT INTO jobs (external_id, title, files, task, status, created_at, source) VALUES (?,?,?,?, 'RUNNING', ?, ?)",
                (external_id, title, json.dumps(files), task, now_iso(), json.dumps(source) if source else None),
            )
        return self.get_job(external_id)  # type: ignore[return-value]

    def get_job(self, external_id: str) -> Job | None:
        with self.conn() as c:
            row = c.execute("SELECT * FROM jobs WHERE external_id = ?", (external_id,)).fetchone()
        return Job.from_row(row) if row else None

    def list_jobs(self, limit: int = 100) -> list[Job]:
        with self.conn() as c:
            rows = c.execute("SELECT * FROM jobs ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [Job.from_row(r) for r in rows]

    def running_jobs(self) -> list[Job]:
        with self.conn() as c:
            rows = c.execute("SELECT * FROM jobs WHERE status = 'RUNNING' ORDER BY id").fetchall()
        return [Job.from_row(r) for r in rows]

    def update_files(self, external_id: str, files: list[str]) -> None:
        with self.conn() as c:
            c.execute("UPDATE jobs SET files = ? WHERE external_id = ?", (json.dumps(files), external_id))

    def mark_ready(
        self, external_id: str, result: str, data: dict[str, Any] | None, error: str | None, reader: str
    ) -> bool:
        """False if the job is gone or no longer running (e.g. after a demo reset)."""
        with self.conn() as c:
            cur = c.execute(
                "UPDATE jobs SET status='READY', result=?, data=?, error=?, reader=?, ready_at=? "
                "WHERE external_id=? AND status='RUNNING'",
                (result, json.dumps(data) if data is not None else None, error, reader, now_iso(), external_id),
            )
            return cur.rowcount > 0

    def update_data(self, external_id: str, data: dict[str, Any], result: str) -> None:
        """The employee edited the result (e.g. HARE's draft reply) before storing it."""
        with self.conn() as c:
            c.execute("UPDATE jobs SET data=?, result=? WHERE external_id=? AND status='READY'",
                      (json.dumps(data), result, external_id))

    def store(self, job: Job, target: str, email: str, name: str) -> bool:
        """Saves the result in the target and marks the job STORED. False if it was not READY."""
        with self.conn() as c:
            cur = c.execute(
                "UPDATE jobs SET status='STORED', stored_at=?, stored_by_email=?, stored_by_name=? "
                "WHERE external_id=? AND status='READY'",
                (now_iso(), email, name, job.external_id),
            )
            if cur.rowcount == 0:
                return False
            c.execute(
                "INSERT INTO stored_results (external_id, target, data, result, stored_at, stored_by) VALUES (?,?,?,?,?,?)",
                (
                    job.external_id,
                    target,
                    json.dumps(job.data) if job.data is not None else None,
                    job.result,
                    now_iso(),
                    email,
                ),
            )
        return True

    def all_stored_results(self) -> list[sqlite3.Row]:
        """Every stored result, newest first."""
        with self.conn() as c:
            return c.execute("SELECT * FROM stored_results ORDER BY id DESC").fetchall()

    def stored_results(self, external_id: str) -> list[sqlite3.Row]:
        with self.conn() as c:
            return c.execute("SELECT * FROM stored_results WHERE external_id = ?", (external_id,)).fetchall()

    def open_titles(self) -> set[str]:
        """Titles of jobs still being read or waiting to be stored."""
        with self.conn() as c:
            rows = c.execute("SELECT title FROM jobs WHERE status IN ('RUNNING', 'READY')").fetchall()
        return {r["title"] for r in rows}

    def all_titles(self) -> set[str]:
        with self.conn() as c:
            return {r["title"] for r in c.execute("SELECT title FROM jobs").fetchall()}

    def reset_all(self) -> None:
        """Demo reset: forgets every job, stored result and pending Horizon call."""
        with self.conn() as c:
            c.execute("DELETE FROM jobs")
            c.execute("DELETE FROM stored_results")
            c.execute("DELETE FROM outbox")

    # ---- outbox ----
    def enqueue(self, method: str, path: str, body: dict[str, Any]) -> None:
        with self.conn() as c:
            c.execute(
                "INSERT INTO outbox (method, path, body, created_at) VALUES (?,?,?,?)",
                (method, path, json.dumps(body), now_iso()),
            )

    def pending_outbox(self) -> list[sqlite3.Row]:
        with self.conn() as c:
            return c.execute("SELECT * FROM outbox WHERE state = 'pending' ORDER BY id").fetchall()

    def outbox_rows(self, limit: int = 50) -> list[sqlite3.Row]:
        with self.conn() as c:
            return c.execute("SELECT * FROM outbox ORDER BY id DESC LIMIT ?", (limit,)).fetchall()

    def outbox_counts(self) -> dict[str, int]:
        with self.conn() as c:
            rows = c.execute("SELECT state, COUNT(*) n FROM outbox GROUP BY state").fetchall()
        return {r["state"]: r["n"] for r in rows}

    def clear_retry_waits(self) -> int:
        with self.conn() as c:
            cur = c.execute("UPDATE outbox SET next_attempt_at = NULL WHERE state = 'pending' AND next_attempt_at IS NOT NULL")
            return cur.rowcount

    def outbox_result(
        self, row_id: int, state: str, attempts: int, error: str | None, next_attempt_at: str | None
    ) -> None:
        with self.conn() as c:
            c.execute(
                "UPDATE outbox SET state=?, attempts=?, last_error=?, next_attempt_at=? WHERE id=?",
                (state, attempts, error, next_attempt_at, row_id),
            )

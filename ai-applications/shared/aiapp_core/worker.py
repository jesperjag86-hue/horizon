"""Background loop: inbox → read → report to Horizon."""

from __future__ import annotations

import logging
import secrets
import shutil
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import inbox
from .config import Settings
from .db import Database, Job
from .horizon import Horizon
from .reader import Reader, ReadError
from .spec import AppSpec

log = logging.getLogger("aiapp.worker")


def new_external_id(app: str) -> str:
    return f"{app.lower()}-{datetime.now(UTC):%Y%m%d}-{secrets.token_hex(4)}"


def result_url(settings: Settings, external_id: str) -> str:
    return f"{settings.public_url}/results/{external_id}"


def failure_result(error: str, files: int) -> str:
    what = "the PDF" if files == 1 else "the PDFs"
    return f"Could not read {what}: {error}. Needs a manual check."


class Worker:
    def __init__(self, spec: AppSpec[Any], settings: Settings, db: Database, horizon: Horizon, reader: Reader):
        self.spec = spec
        self.settings = settings
        self.db = db
        self.horizon = horizon
        self.reader = reader
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # ---- one round ----
    def run_once(self) -> None:
        self.horizon.flush()
        items, rejected = inbox.scan(self.settings.inbox_dir, self.spec.files_per_job)
        for path, reason in rejected:
            self._reject(path, reason)
        for item in items:
            self._take(item)
        # Read everything that is running: new jobs, and jobs left over from a restart.
        for job in self.db.running_jobs():
            self._read(job)
            self.horizon.flush()

    def _reject(self, path: Path, reason: str) -> None:
        target = self.settings.rejected_dir / f"{datetime.now(UTC):%Y%m%d-%H%M%S}-{path.name}"
        shutil.move(str(path), target)
        log.warning("Rejected %s: %s (moved to %s)", path.name, reason, target)

    def _take(self, item: inbox.InboxItem) -> Job:
        """Moves the PDF(s) out of the inbox and tells Horizon the task has started."""
        external_id = new_external_id(self.spec.name)
        work = self.settings.processing_dir / external_id
        work.mkdir(parents=True)
        moved = []
        for f in item.files:
            dest = work / f.name
            shutil.move(str(f), dest)
            moved.append(dest)
        if item.source.is_dir():
            shutil.rmtree(item.source, ignore_errors=True)

        names = [f.name for f in moved]
        title = " vs ".join(names)
        task = self.spec.task_description(names)
        job = self.db.create_job(external_id, title, [str(p) for p in moved], task)
        self.horizon.task_started(external_id, title, task)
        log.info("Started %s: %s", external_id, title)
        return job

    def _read(self, job: Job) -> None:
        files = [Path(f) for f in job.files]
        data: dict[str, Any] | None = None
        error: str | None = None
        try:
            model = self.reader.read(self.spec, files)
            data = model.model_dump(mode="json")
            result = self.spec.summarize(model)
        except ReadError as e:
            error = str(e)
            result = failure_result(error, len(files))
        except Exception as e:  # unexpected: still finish the task so a person sees it
            log.exception("Reading %s failed", job.external_id)
            error = f"unexpected error ({type(e).__name__})"
            result = failure_result(error, len(files))

        # Keep the PDFs with the job so employees can open them on the result page.
        done = self.settings.done_dir / job.external_id
        done.mkdir(parents=True, exist_ok=True)
        kept = []
        for f in files:
            if f.exists():
                shutil.move(str(f), done / f.name)
            kept.append(str(done / f.name))
        shutil.rmtree(self.settings.processing_dir / job.external_id, ignore_errors=True)
        self.db.update_files(job.external_id, kept)

        self.db.mark_ready(job.external_id, result, data, error, self.reader.name)
        self.horizon.task_ready(job.external_id, result, result_url(self.settings, job.external_id))
        log.info("Ready %s: %s", job.external_id, result)

    # ---- background thread ----
    def wake(self) -> None:
        self._wake.set()

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name=f"{self.spec.name}-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=10)

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.run_once()
            except Exception:
                log.exception("Worker round failed")
            self._wake.wait(self.settings.poll_seconds)
            self._wake.clear()

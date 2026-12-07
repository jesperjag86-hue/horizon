"""Background loop: inbox → read → report to Horizon."""

from __future__ import annotations

import logging
import random
import secrets
import shutil
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import inbox
from .config import Settings
from .db import Database, Job
from .horizon import Horizon
from .mailsource import describe, read_note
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
        self.paused = False  # demo: running jobs wait (Horizon's "Pause AI apps")
        # PDFs are read in the background, so a slow read never holds up
        # Horizon updates (e.g. a Store) or other files.
        self._pool = ThreadPoolExecutor(max_workers=settings.read_workers, thread_name_prefix=f"{spec.name}-read")
        self._inflight: set[str] = set()
        self._inflight_lock = threading.Lock()
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # ---- one round ----
    def run_once(self, wait: bool = False) -> None:
        """Sends pending Horizon calls, takes new PDFs from the inbox and starts
        reading them. With wait=True (tests), returns when the reading is done."""
        self.horizon.flush()
        items, rejected = inbox.scan(self.settings.inbox_dir, self.spec.files_per_job, types=self.spec.input_types)
        for path, reason in rejected:
            self._reject(path, reason)
        for item in items:
            self._take(item)  # None if rejected
        self.horizon.flush()

        futures: list[Future[None]] = []
        if not self.paused:
            # New jobs, and jobs left over from a restart.
            for job in self.db.running_jobs():
                with self._inflight_lock:
                    if job.external_id in self._inflight:
                        continue
                    self._inflight.add(job.external_id)
                futures.append(self._pool.submit(self._read_in_background, job))
        if wait:
            for f in futures:
                f.result()
            self.horizon.flush()

    def _reject(self, path: Path, reason: str) -> None:
        target = self.settings.rejected_dir / f"{datetime.now(UTC):%Y%m%d-%H%M%S}-{path.name}"
        shutil.move(str(path), target)
        log.warning("Rejected %s: %s (moved to %s)", path.name, reason, target)

    def _take(self, item: inbox.InboxItem) -> Job | None:
        """Moves the PDF(s) out of the inbox and tells Horizon the task has started.
        Every PDF must come through the mailbox: without the mail handler's note it is rejected."""
        source = read_note(item.note)
        if source is None and self.settings.mail_only:
            self._reject(item.source, "did not come through the mailbox (no note from the mail handler)")
            if item.note and item.note.exists():
                item.note.unlink()
            return None
        external_id = new_external_id(self.spec.name)
        work = self.settings.processing_dir / external_id
        work.mkdir(parents=True)
        moved = []
        for f in item.files:
            dest = work / f.name
            shutil.move(str(f), dest)
            moved.append(dest)
        if item.note and item.note.exists():
            item.note.unlink()  # the source is kept with the job
        if item.source.is_dir():
            shutil.rmtree(item.source, ignore_errors=True)

        names = [f.name for f in moved]
        title = " vs ".join(names)
        if all(f.suffix.lower() == ".txt" for f in moved) and (source or {}).get("subject"):
            title = source["subject"]  # a mail as text (HARE): the subject says what it is about
        task = self.spec.task_description(names)
        job = self.db.create_job(external_id, title, [str(p) for p in moved], task, source)
        self.horizon.task_started(external_id, title, f"{task} {describe(source)}".strip(),
                                  mail_id=(source or {}).get("mail_id"))
        log.info("Started %s: %s", external_id, title)
        return job

    def _read_in_background(self, job: Job) -> None:
        # Staging -> Running in Horizon; the main loop sends it (woken now).
        self.horizon.task_running(job.external_id)
        self.wake()
        try:
            self._read(job)
        except Exception:
            log.exception("Reading %s failed", job.external_id)
        finally:
            with self._inflight_lock:
                self._inflight.discard(job.external_id)
            self.wake()  # send the result to Horizon now

    def _read(self, job: Job, simulate_reading_time: bool = True) -> None:
        if self.settings.demo_mode and simulate_reading_time:
            # Demo: the dummy reader is instant, so take a while like a real read.
            if self._stop.wait(random.uniform(*self.settings.demo_read_seconds)):
                return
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

        if not self.db.mark_ready(job.external_id, result, data, error, self.reader.name):
            return  # the job was removed meanwhile (demo reset)
        self.horizon.task_ready(job.external_id, result, result_url(self.settings, job.external_id))
        log.info("Ready %s: %s", job.external_id, result)

    # ---- demo controls (called by Horizon's demo controls) ----
    def demo_reset(self) -> None:
        """Demo: forgets every job. New PDFs arrive through the mailbox again."""
        self.paused = False
        self.db.reset_all()
        for d in (self.settings.inbox_dir, self.settings.processing_dir, self.settings.done_dir, self.settings.rejected_dir):
            shutil.rmtree(d, ignore_errors=True)
        self.settings.ensure_dirs()
        self.wake()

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
        self._pool.shutdown(wait=False, cancel_futures=True)

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.run_once()
            except Exception:
                log.exception("Worker round failed")
            self._wake.wait(self.settings.poll_seconds)
            self._wake.clear()

"""Background loop: inbox → read → report to Horizon."""

from __future__ import annotations

import logging
import random
import secrets
import shutil
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import inbox
from .config import Settings
from .db import Database, Job
from .horizon import Horizon
from .pdfgen import settle, write_pdf
from .reader import Reader, ReadError
from .spec import AppSpec, DemoSample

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
        self.paused = False  # demo: no new sample PDFs, and running jobs wait
        self.demo = DemoFeeder(self) if settings.demo_mode else None
        # PDFs are read in the background, so a slow read never holds up
        # Horizon updates (e.g. a Store) or other files.
        self._pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix=f"{spec.name}-read")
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
        if self.demo and not self.paused:
            self.demo.maybe_feed()
        items, rejected = inbox.scan(self.settings.inbox_dir, self.spec.files_per_job)
        for path, reason in rejected:
            self._reject(path, reason)
        for item in items:
            self._take(item)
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

    def _read_in_background(self, job: Job) -> None:
        try:
            self._read(job)
        except Exception:
            log.exception("Reading %s failed", job.external_id)
        finally:
            with self._inflight_lock:
                self._inflight.discard(job.external_id)
            self.wake()  # send the result to Horizon now

    def _read(self, job: Job, simulate_reading_time: bool = True) -> None:
        if self.demo and simulate_reading_time:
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
    def demo_reset(self) -> list[str]:
        """Forgets everything and starts the demo's sample tasks again."""
        assert self.demo is not None
        self.paused = False
        self.db.reset_all()
        for d in (self.settings.inbox_dir, self.settings.processing_dir, self.settings.done_dir, self.settings.rejected_dir):
            shutil.rmtree(d, ignore_errors=True)
        self.settings.ensure_dirs()
        started = self.demo.start_board()
        self.wake()
        return started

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


class DemoFeeder:
    """Demo mode: drops a sample PDF into the app's own inbox now and then,
    so tasks keep arriving in Horizon through the normal flow."""

    def __init__(self, worker: Worker, rand: random.Random | None = None):
        self.worker = worker
        self.rand = rand or random.Random()
        self.next_at = time.time() + self.rand.uniform(5, max(5.0, worker.settings.demo_new_task_seconds))

    def maybe_feed(self, now: float | None = None) -> None:
        interval = self.worker.settings.demo_new_task_seconds
        if interval <= 0:
            return  # off: documents arrive another way (e.g. the mail handler)
        now = time.time() if now is None else now
        if now < self.next_at:
            return
        self.next_at = now + self.rand.uniform(0.5 * interval, 1.5 * interval)
        self.feed()

    def waiting_in_inbox(self) -> set[str]:
        """Titles of samples dropped in the inbox but not picked up yet."""
        titles = set()
        for entry in self.worker.settings.inbox_dir.iterdir():
            if entry.is_dir():
                pdfs = [p for p in entry.iterdir() if p.suffix.lower() == ".pdf"]
                titles.add(" vs ".join(p.name for p in inbox.order_pair(pdfs)))
            elif entry.suffix.lower() == ".pdf":
                titles.add(entry.name)
        return titles

    def pick(self) -> DemoSample | None:
        """A sample that is not open right now, preferring one not seen at all."""
        samples = self.worker.spec.demo_samples
        open_titles = self.worker.db.open_titles() | self.waiting_in_inbox()
        if not samples or len(open_titles) >= self.worker.settings.demo_max_open:
            return None
        seen = self.worker.db.all_titles()
        free = [s for s in samples if s.title not in open_titles]
        fresh = [s for s in free if s.title not in seen]
        pool = fresh or free
        return self.rand.choice(pool) if pool else None

    def write(self, sample: DemoSample) -> None:
        inbox_dir = self.worker.settings.inbox_dir
        folder = inbox_dir if len(sample.files) == 1 else inbox_dir / f"sample-{secrets.token_hex(3)}"
        for name, title in sample.files:
            settle(write_pdf(folder / name, text=title, title=title))

    def feed(self) -> str | None:
        """Drops one sample into the inbox. Returns its title, or None if there is no room."""
        sample = self.pick()
        if sample is None:
            return None
        self.write(sample)
        log.info("Demo: new sample %s", sample.title)
        self.worker.wake()
        return sample.title

    def start_board(self) -> list[str]:
        """The tasks a demo reset starts with (spec.demo_start)."""
        w = self.worker
        users = list(w.settings.users.values())
        completer = users[1] if len(users) > 1 else (users[0] if users else None)
        started = []
        for state, sample in zip(w.spec.demo_start, w.spec.demo_samples):
            folder = w.settings.inbox_dir / f"start-{secrets.token_hex(3)}"
            for name, title in sample.files:
                write_pdf(folder / name, text=title, title=title)
            files = [folder / name for name, _ in sample.files]
            job = w._take(inbox.InboxItem(folder, files))
            if state in ("ready", "completed"):
                w._read(job, simulate_reading_time=False)
            if state == "completed" and completer:
                ready = w.db.get_job(job.external_id)
                if ready and w.db.store(ready, w.spec.store_target, completer.email, completer.name):
                    w.horizon.task_stored(job.external_id, completer.email)
            started.append(f"{sample.title} ({state})")
        self.next_at = time.time() + w.settings.demo_new_task_seconds
        return started

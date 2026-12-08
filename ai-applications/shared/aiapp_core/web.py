"""The AI application's web pages: login, result list, result page with Store."""

from __future__ import annotations

import hmac
import logging
from datetime import datetime
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import quote

import json

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

from .config import Settings, User
from .db import Database, Job
from .horizon import Horizon, Sender, urllib_sender
from .inbox import mark_settled
from .mailsource import place_in_inbox
from .reader import MAX_PDF_BYTES
from .reader import Reader, make_reader
from .spec import AppSpec, DisplayRow
from .worker import Worker

log = logging.getLogger("aiapp.web")
TEMPLATES = Jinja2Templates(directory=str(Path(__file__).parent / "templates"))


def _when(value: str | None) -> str:
    """'2026-12-01T19:00:19+00:00' -> '1 Dec 2026, 19:00 UTC'."""
    if not value:
        return ""
    try:
        d = datetime.fromisoformat(value)
    except ValueError:
        return value
    return f"{d.day} {d:%b %Y, %H:%M} UTC"


TEMPLATES.env.filters["when"] = _when

STATUS_LABEL = {"RUNNING": "Reading", "READY": "Ready to store", "STORED": "Stored"}


def _utf8(data: bytes) -> bool:
    try:
        data.decode("utf-8")
        return True
    except UnicodeDecodeError:
        return False


def _safe_next(target: str | None) -> str:
    # Only allow local paths, so the login page cannot redirect to another site.
    return target if target and target.startswith("/") and not target.startswith("//") else "/"


def create_app(
    spec: AppSpec[Any],
    settings: Settings,
    *,
    reader: Reader | None = None,
    sender: Sender = urllib_sender,
    start_worker: bool = True,
) -> FastAPI:
    settings.ensure_dirs()
    db = Database(settings.db_path)
    horizon = Horizon(db, settings.horizon_url, settings.horizon_api_key, sender)
    reader = reader or make_reader(settings.use_claude(), settings.claude_model, settings.claude_effort)
    worker = Worker(spec, settings, db, horizon, reader)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        log.info(
            "%s started: inbox %s, reader %s, Horizon %s",
            spec.name, settings.inbox_dir, reader.name, settings.horizon_url or "not configured",
        )
        if settings.session_secret_is_random:
            log.warning("SESSION_SECRET is not set: everyone is logged out when the app restarts")
        if not settings.users:
            log.warning("APP_USERS is empty: nobody can log in")
        if settings.demo_mode:
            log.info("%s is in DEMO MODE: dummy reader, one-click login", spec.name)
            if not settings.demo_control_token:
                log.warning("DEMO_CONTROL_TOKEN is not set: Horizon's demo controls cannot reach %s", spec.name)
        if start_worker:
            worker.start()
        yield
        if start_worker:
            worker.stop()

    app = FastAPI(title=spec.name, lifespan=lifespan)
    app.add_middleware(SessionMiddleware, secret_key=settings.session_secret, same_site="lax", https_only=False)
    app.state.spec, app.state.settings, app.state.db = spec, settings, db
    app.state.horizon, app.state.worker, app.state.reader = horizon, worker, reader

    def current_user(request: Request) -> User | None:
        email = request.session.get("email")
        return settings.users.get(email) if email else None

    def page(request: Request, name: str, **ctx: Any) -> HTMLResponse:
        return TEMPLATES.TemplateResponse(
            request,
            name,
            {"spec": spec, "settings": settings, "user": current_user(request), "status_label": STATUS_LABEL, **ctx},
        )

    def require_login(request: Request) -> User | RedirectResponse:
        # Demo mode: a link from Horizon carries ?demo_user=<email>, so the task
        # opens at once instead of asking for a login. Only for configured users.
        demo_email = request.query_params.get("demo_user", "").strip().lower()
        if settings.demo_mode and demo_email in settings.users:
            request.session["email"] = demo_email
            return RedirectResponse(request.url.path, status_code=303)  # same page, without the parameter
        user = current_user(request)
        if user:
            return user
        return RedirectResponse(f"/login?next={quote(request.url.path)}", status_code=303)

    def display_rows(job: Job) -> list[DisplayRow]:
        if job.data is None:
            return []
        try:
            return spec.display(spec.output_model.model_validate(job.data))
        except Exception:
            log.exception("Could not display data for %s", job.external_id)
            return []

    # ---- login ----
    @app.get("/login", response_class=HTMLResponse)
    def login_form(request: Request, next: str = "/"):
        return page(request, "login.html", next=_safe_next(next), error=None)

    @app.post("/login")
    def login(request: Request, email: str = Form(...), password: str = Form(...), next: str = Form("/")):
        user = settings.users.get(email.strip().lower())
        if not user or not hmac.compare_digest(user.password.encode(), password.encode()):
            return page(request, "login.html", next=_safe_next(next), error="Wrong email or password.")
        request.session["email"] = user.email
        return RedirectResponse(_safe_next(next), status_code=303)

    @app.post("/login/demo")
    def login_demo(request: Request, email: str = Form(...), next: str = Form("/")):
        """Demo mode only: log in as a configured user without a password."""
        user = settings.users.get(email.strip().lower())
        if not settings.demo_mode or not user:
            raise HTTPException(404)
        request.session["email"] = user.email
        return RedirectResponse(_safe_next(next), status_code=303)

    @app.post("/logout")
    def logout(request: Request):
        request.session.clear()
        return RedirectResponse("/login", status_code=303)

    # ---- pages ----
    @app.get("/", response_class=HTMLResponse)
    def jobs(request: Request):
        user = require_login(request)
        if isinstance(user, RedirectResponse):
            return user
        return page(request, "jobs.html", jobs=db.list_jobs(), outbox=db.outbox_counts())

    @app.get("/results/{external_id}", response_class=HTMLResponse)
    def result(request: Request, external_id: str):
        user = require_login(request)
        if isinstance(user, RedirectResponse):
            return user
        job = db.get_job(external_id)
        if not job:
            raise HTTPException(404, f"{spec.name} has no result with this id")
        return page(request, "result.html", job=job, rows=display_rows(job), file_names=[Path(f).name for f in job.files])

    @app.get("/results/{external_id}/files/{index}")
    def result_file(request: Request, external_id: str, index: int):
        if not current_user(request):
            raise HTTPException(401)
        job = db.get_job(external_id)
        if not job or not (0 <= index < len(job.files)) or not Path(job.files[index]).exists():
            raise HTTPException(404)
        path = Path(job.files[index])
        media = "text/plain; charset=utf-8" if path.suffix.lower() == ".txt" else "application/pdf"
        return FileResponse(path, media_type=media, filename=path.name)

    @app.post("/results/{external_id}/store")
    def store(request: Request, external_id: str, edited: str | None = Form(None)):
        user = require_login(request)
        if isinstance(user, RedirectResponse):
            return user
        job = db.get_job(external_id)
        if not job:
            raise HTTPException(404)
        if job.status == "READY" and edited is not None and spec.editable_field and job.data is not None and job.error is None:
            # The employee changed the editable field (HARE: the reply) before storing it.
            data = {**job.data, spec.editable_field: edited.strip()}
            db.update_data(job.external_id, data, spec.summarize(spec.output_model.model_validate(data)))
            job = db.get_job(external_id) or job
        if job.status == "READY":
            # A failed read has nothing to store: the employee confirms it is handled.
            target = spec.store_target if job.error is None else "handled-manually"
            if db.store(job, target, user.email, user.name):
                horizon.task_stored(job.external_id, user.email)
                worker.wake()  # send it to Horizon now, in the background
                log.info("%s stored by %s", job.external_id, user.email)
        return RedirectResponse(f"/results/{quote(external_id)}", status_code=303)

    # ---- demo controls: called by Horizon's demo controls, demo mode only ----
    def require_demo(request: Request) -> None:
        token = request.headers.get("x-demo-token", "")
        if not settings.demo_mode:
            raise HTTPException(404, "Demo mode is off")
        if not settings.demo_control_token or not hmac.compare_digest(token, settings.demo_control_token):
            raise HTTPException(403, "Wrong demo control token")

    def demo_status() -> dict[str, Any]:
        # Horizon is calling us, so it is reachable: send anything that is waiting now.
        if db.pending_outbox():
            horizon.retry_now()
            worker.wake()
        return {"app": spec.name, "paused": worker.paused, "open": len(db.open_titles())}

    @app.get("/demo/status")
    def demo_status_endpoint(request: Request):
        require_demo(request)
        return demo_status()

    @app.post("/demo/pause")
    def demo_pause(request: Request):
        require_demo(request)
        worker.paused = True
        return demo_status()

    @app.post("/demo/resume")
    def demo_resume(request: Request):
        require_demo(request)
        worker.paused = False
        worker.wake()
        return demo_status()

    @app.post("/demo/reset")
    def demo_reset(request: Request):
        require_demo(request)
        worker.demo_reset()
        return {**demo_status(), "started": []}

    # ---- the mail handler's hand-over over HTTP ----
    @app.post("/inbox")
    async def receive(request: Request, files: list[UploadFile] = File(...), note: str = Form(...)):
        """The mail handler delivers PDF(s) with their mail note. Same result as the
        mail handler writing into the inbox folder: the worker picks it up."""
        if not settings.inbox_token:
            raise HTTPException(404, "HTTP hand-over is off (INBOX_TOKEN not set)")
        auth = request.headers.get("authorization", "")
        if not hmac.compare_digest(auth, f"Bearer {settings.inbox_token}"):
            raise HTTPException(401, "Wrong inbox token")
        if len(files) != spec.files_per_job:
            raise HTTPException(400, f"{spec.name} takes {spec.files_per_job} PDF(s) per task, got {len(files)}")
        try:
            source = json.loads(note)
        except ValueError:
            raise HTTPException(400, "The note is not valid JSON")
        if not isinstance(source, dict) or not source.get("mail_id"):
            raise HTTPException(400, "The note must say which mail the PDF came from (mail_id)")
        received = []
        for f in files:
            data = await f.read(MAX_PDF_BYTES + 1)
            if len(data) > MAX_PDF_BYTES:
                raise HTTPException(413, f"{f.filename} is larger than {MAX_PDF_BYTES // (1024 * 1024)} MB")
            name = (f.filename or "").lower()
            is_pdf = data.startswith(b"%PDF") and ".pdf" in spec.input_types
            is_txt = name.endswith(".txt") and ".txt" in spec.input_types and _utf8(data)
            if not (is_pdf or is_txt):
                kinds = " or ".join({".pdf": "a PDF", ".txt": "a text file (.txt)"}.get(t, t) for t in spec.input_types)
                raise HTTPException(400, f"{f.filename} is not {kinds}")
            received.append((f.filename or "attachment.pdf", data))
        placed = place_in_inbox(settings.inbox_dir, received, source)
        for p in placed:
            mark_settled(p)  # written complete: the worker can take it at once
        worker.wake()
        log.info("Received by HTTP from the mail handler: %s", ", ".join(p.name for p in placed))
        return {"ok": True, "placed": [p.name for p in placed]}

    # ---- other apps look up stored results (HIPPO: a policy, for HIRO) ----
    @app.get("/api/records")
    def records(request: Request, value: str):
        """The stored results whose spec.lookup_field equals value, newest first; in demo mode
        also the demo records. Container to container, with the INBOX_TOKEN."""
        if not spec.lookup_field or not settings.inbox_token:
            raise HTTPException(404, "This app has no lookup")
        if not hmac.compare_digest(request.headers.get("authorization", ""), f"Bearer {settings.inbox_token}"):
            raise HTTPException(401, "Wrong token")
        field, found = spec.lookup_field, []
        for row in db.all_stored_results():
            data = json.loads(row["data"] or "{}")
            if isinstance(data, dict) and str(data.get(field) or "") == value:
                found.append({**data, "stored_at": row["stored_at"], "source": "stored"})
        if settings.demo_mode and spec.demo_records:
            found += [{**r, "source": "demo register"} for r in spec.demo_records() if str(r.get(field) or "") == value]
        return {"app": spec.name, "field": field, "records": found}

    @app.get("/health")
    def health():
        counts = db.outbox_counts()
        return JSONResponse(
            {
                "app": spec.name,
                "reader": reader.name,
                "horizon": "configured" if horizon.configured else "not configured",
                "outbox_pending": counts.get("pending", 0),
                "outbox_failed": counts.get("failed", 0),
                "demo_mode": settings.demo_mode,
            }
        )

    return app

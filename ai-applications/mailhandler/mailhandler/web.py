"""The mail handler's web pages: the mailbox, and routing the mails it couldn't route."""

from __future__ import annotations

import hmac
import logging
import random
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import FastAPI, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

from aiapp_core.config import User
from aiapp_core.horizon import Sender, urllib_sender

from .config import APPS, Rules, Settings
from .fakemail import deliver_fake_mail
from .service import MailHandler

log = logging.getLogger("mailhandler")
TEMPLATES = Jinja2Templates(directory=str(Path(__file__).parent / "templates"))

STATUS = {
    "received": ("In mailbox", "muted"),
    "processing": ("Processing…", "busy"),
    "routed": ("Routed", "ok"),
    "routed-by-hand": ("Routed by hand", "ok"),
    "needs-routing": ("Needs routing", "warn"),
    "dismissed": ("Not relevant", "muted"),
    "rejected": ("Rejected", "bad"),
}


def _when(value: str | None) -> str:
    if not value:
        return ""
    try:
        d = datetime.fromisoformat(value)
    except ValueError:
        return value
    return f"{d.day} {d:%b, %H:%M:%S} UTC"


TEMPLATES.env.filters["when"] = _when


_MIX = "IPQRIUIPQIRXIPQIRPIUQIPRIXIQPP"  # mixed, so every column gets work early on
_KINDS = {"I": "invoice", "P": "policy", "R": "renewal", "Q": "question", "U": "unclear", "X": "unknown_sender"}
STARTING_MAILS = tuple(_KINDS[c] for c in _MIX)


class Loop:
    """Background: fake incoming mail now and then, and handling the mailbox."""

    def __init__(self, mh: MailHandler, generate: bool):
        self.mh = mh
        self.generate = generate
        self.paused = False
        self.rand = random.Random()
        self.next_mail = time.time() + 3
        # Mails waiting to arrive one by one (the starting mails after a demo reset).
        self.queue: list[str] = []
        self.next_queued = 0.0
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread: threading.Thread | None = None

    def new_mail(self, kind: str | None = None) -> str:
        mail = deliver_fake_mail(self.mh.settings.new_dir, self.rand, kind=kind)
        log.info("New mail (%s): %s", mail.kind, mail.subject)
        self._wake.set()
        return mail.subject

    # What a "Reset demo" starts with: 30 example mails, arriving one by one. Work for
    # every AI app (10 invoices for HIRO, 7 policies for HIPPO, 4 renewals for HORSE,
    # 5 customer questions for HARE), and 4 for the Failure column (2 unclear mails
    # to route, 2 from unknown senders).
    STARTING_MAILS = STARTING_MAILS

    @property
    def gap_seconds(self) -> float:
        """Time between the starting mails: MAIL_ARRIVAL_SECONDS, or (if 0) about as long
        as the mail handler needs for one, so it just keeps up."""
        s = self.mh.settings
        return s.arrival_seconds or max(1.0, s.pickup_seconds + s.processing_seconds)

    def send_starting_mails(self) -> list[str]:
        """The starting mails arrive one by one, not all at once. Returns their kinds."""
        self.queue = list(self.STARTING_MAILS)
        self.next_queued = 0.0
        self.next_mail = time.time() + self.gap_seconds * len(self.queue) + self.mh.settings.mail_every_seconds
        self._wake.set()
        return list(self.STARTING_MAILS)

    def run_once(self) -> None:
        s = self.mh.settings
        if self.queue and not self.paused and time.time() >= self.next_queued:
            self.new_mail(self.queue.pop(0))
            self.next_queued = time.time() + self.gap_seconds
        if self.generate and not self.paused and not self.queue and time.time() >= self.next_mail:
            self.new_mail()
            self.next_mail = time.time() + self.rand.uniform(0.5 * s.mail_every_seconds, 1.5 * s.mail_every_seconds)
        self.mh.handle_mailbox()

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.run_once()
            except Exception:
                log.exception("Mailbox round failed")
            self._wake.wait(self.mh.settings.poll_seconds)
            self._wake.clear()

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name="mailhandler", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=10)


def create_app(settings: Settings, rules: Rules, *, sender: Sender = urllib_sender, start_loop: bool = True) -> FastAPI:
    mh = MailHandler(settings, rules, sender)
    loop = Loop(mh, settings.generate_mail)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        log.info("Mailbox %s; inboxes: %s", settings.mailbox_dir, ", ".join(f"{a} → {p}" for a, p in settings.inboxes.items()))
        log.info("Mail handler page: %s; Horizon: %s", settings.public_url, settings.horizon_url or "not configured")
        if settings.generate_mail:
            log.info("Fake incoming mail: about one every %ss", int(settings.mail_every_seconds))
        if start_loop:
            loop.start()
        yield
        if start_loop:
            loop.stop()

    app = FastAPI(title="Mail handler", lifespan=lifespan)
    app.add_middleware(SessionMiddleware, secret_key=settings.session_secret, same_site="lax")
    app.state.mh, app.state.loop = mh, loop

    def current_user(request: Request) -> User | None:
        email = request.session.get("email")
        return settings.users.get(email) if email else None

    def require_login(request: Request) -> User | RedirectResponse:
        demo_email = request.query_params.get("demo_user", "").strip().lower()
        if settings.demo_mode and demo_email in settings.users:
            request.session["email"] = demo_email
            return RedirectResponse(request.url.path, status_code=303)
        user = current_user(request)
        return user or RedirectResponse(f"/login?next={quote(request.url.path)}", status_code=303)

    def page(request: Request, name: str, **ctx: Any) -> HTMLResponse:
        return TEMPLATES.TemplateResponse(request, name, {
            "settings": settings, "user": current_user(request), "status": STATUS, "apps": APPS, **ctx})

    def safe_next(target: str | None) -> str:
        return target if target and target.startswith("/") and not target.startswith("//") else "/"

    # ---- login ----
    @app.get("/login", response_class=HTMLResponse)
    def login_form(request: Request, next: str = "/"):
        return page(request, "login.html", next=safe_next(next), error=None)

    @app.post("/login")
    def login(request: Request, email: str = Form(...), password: str = Form(...), next: str = Form("/")):
        user = settings.users.get(email.strip().lower())
        if not user or not hmac.compare_digest(user.password.encode(), password.encode()):
            return page(request, "login.html", next=safe_next(next), error="Wrong email or password.")
        request.session["email"] = user.email
        return RedirectResponse(safe_next(next), status_code=303)

    @app.post("/login/demo")
    def login_demo(request: Request, email: str = Form(...), next: str = Form("/")):
        user = settings.users.get(email.strip().lower())
        if not settings.demo_mode or not user:
            raise HTTPException(404)
        request.session["email"] = user.email
        return RedirectResponse(safe_next(next), status_code=303)

    @app.post("/logout")
    def logout(request: Request):
        request.session.clear()
        return RedirectResponse("/login", status_code=303)

    # ---- pages ----
    @app.get("/", response_class=HTMLResponse)
    def mailbox(request: Request, show: str = "all"):
        user = require_login(request)
        if isinstance(user, RedirectResponse):
            return user
        mails = mh.list()
        if show == "needs-routing":
            mails = [m for m in mails if m.status == "needs-routing"]
        return page(request, "mailbox.html", mails=mails, stats=mh.stats(), show=show, paused=loop.paused)

    @app.get("/mails/{mail_id}", response_class=HTMLResponse)
    def mail_page(request: Request, mail_id: str, error: str | None = None):
        user = require_login(request)
        if isinstance(user, RedirectResponse):
            return user
        mail = mh.get(mail_id)
        if not mail:
            raise HTTPException(404, "No mail with this id")
        return page(request, "mail.html", mail=mail, error=error)

    @app.post("/mails/{mail_id}/route")
    def route_mail(request: Request, mail_id: str, app_name: str = Form("")):
        user = require_login(request)
        if isinstance(user, RedirectResponse):
            return user
        target = app_name.upper() if app_name.upper() in APPS else None
        try:
            mh.route_by_hand(mail_id, target, user.email)
        except ValueError as e:
            return RedirectResponse(f"/mails/{quote(mail_id)}?error={quote(str(e))}", status_code=303)
        loop._wake.set()  # send the result to Horizon now
        return RedirectResponse(f"/mails/{quote(mail_id)}", status_code=303)

    @app.get("/health")
    def health():
        counts = mh.db.outbox_counts()
        return JSONResponse({"app": "MAIL", **mh.stats(), "horizon": "configured" if mh.horizon.configured else "not configured",
                             "outbox_pending": counts.get("pending", 0), "outbox_failed": counts.get("failed", 0),
                             "demo_mode": settings.demo_mode})

    # ---- demo controls (Horizon's demo bar), demo mode only ----
    def require_demo(request: Request) -> None:
        if not settings.demo_mode:
            raise HTTPException(404, "Demo mode is off")
        token = request.headers.get("x-demo-token", "")
        if not settings.demo_control_token or not hmac.compare_digest(token, settings.demo_control_token):
            raise HTTPException(403, "Wrong demo control token")

    def demo_status() -> dict[str, Any]:
        if mh.db.pending_outbox():
            mh.horizon.retry_now()
            loop._wake.set()
        return {"app": "MAIL", "paused": loop.paused, "open": mh.stats()["needs_routing"]}

    @app.get("/demo/status")
    def d_status(request: Request):
        require_demo(request)
        return demo_status()

    @app.post("/demo/pause")
    def d_pause(request: Request):
        require_demo(request)
        loop.paused = True
        return demo_status()

    @app.post("/demo/resume")
    def d_resume(request: Request):
        require_demo(request)
        loop.paused = False
        return demo_status()

    @app.post("/demo/new-task")
    def d_new(request: Request):
        require_demo(request)
        return {**demo_status(), "started": loop.new_mail()}

    @app.post("/demo/reset")
    def d_reset(request: Request):
        require_demo(request)
        mh.reset()
        loop.paused = False
        started = loop.send_starting_mails()
        return {**demo_status(), "started": started}

    return app

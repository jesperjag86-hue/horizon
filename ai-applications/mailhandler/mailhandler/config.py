"""Settings and routing rules."""

from __future__ import annotations

import os
import secrets
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from aiapp_core.config import User, _parse_users

APPS = ("HIRO", "HIPPO", "HORSE", "HARE")


@dataclass(frozen=True)
class Rules:
    allowed_sender_domains: tuple[str, ...] = ()
    addresses: dict[str, str] = field(default_factory=dict)  # recipient -> HIRO | POLICY
    senders: dict[str, str] = field(default_factory=dict)  # sender domain -> HIRO | POLICY
    keywords: dict[str, tuple[str, ...]] = field(default_factory=dict)  # HIRO | POLICY | COMPARISON | QUESTION -> words

    @classmethod
    def load(cls, path: Path) -> "Rules":
        data = tomllib.loads(path.read_text())
        return cls(
            allowed_sender_domains=tuple(d.lower() for d in data.get("allowed_sender_domains", [])),
            addresses={k.lower(): v.upper() for k, v in data.get("addresses", {}).items()},
            senders={k.lower(): v.upper() for k, v in data.get("senders", {}).items()},
            keywords={k.upper(): tuple(w.lower() for w in v) for k, v in data.get("keywords", {}).items()},
        )


def _target(value: str) -> Path | str:
    """A folder, or an http(s) address of an app's POST /inbox."""
    return value.rstrip("/") if value.startswith(("http://", "https://")) else Path(value).resolve()


@dataclass(frozen=True)
class Settings:
    generate_mail: bool
    mail_every_seconds: float
    mailbox_dir: Path
    # Per app: its inbox folder, or the http address of its POST /inbox (Docker Compose).
    inboxes: dict[str, Path | str]
    routing_file: Path
    poll_seconds: float
    # How long a new mail shows as "Processing" before it is routed and moved.
    processing_seconds: float = 5.0
    pickup_seconds: float = 0.0  # how long a new mail waits in the mailbox before it is picked up
    # Time between the demo's starting mails. 0 = as long as the handler needs for one
    # (it keeps up); shorter = mails arrive faster than it can handle, so they pile up.
    arrival_seconds: float = 0.0
    # Web page and Horizon ("Needs routing" tasks)
    port: int = 8004
    public_url: str = "http://localhost:8004"
    db_path: Path = Path("./data/mailhandler.db")
    horizon_url: str | None = None  # how the mail handler reaches Horizon's API
    horizon_api_key: str | None = None
    horizon_public_url: str | None = None  # how browsers reach Horizon (for links)
    users: dict[str, User] = field(default_factory=dict)
    session_secret: str = ""
    # Demo mode: one-click login, and Horizon's demo controls (pause, new mail, reset)
    demo_mode: bool = False
    demo_control_token: str | None = None
    inbox_token: str | None = None  # for the apps' POST /inbox

    @property
    def new_dir(self) -> Path:
        return self.mailbox_dir / "new"

    def ensure_dirs(self) -> None:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        for name in ("new", "processed", "needs-routing", "rejected"):
            (self.mailbox_dir / name).mkdir(parents=True, exist_ok=True)
        for inbox in self.inboxes.values():
            if isinstance(inbox, Path):
                inbox.mkdir(parents=True, exist_ok=True)

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> "Settings":
        e = os.environ if env is None else env
        return cls(
            generate_mail=e.get("GENERATE_MAIL", "true").lower() == "true",
            mail_every_seconds=float(e.get("MAIL_EVERY_SECONDS", "30")),
            mailbox_dir=Path(e.get("MAILBOX_DIR", "./data/mailbox")).resolve(),
            inboxes={app: _target(e.get(f"{app}_INBOX", f"../{app.lower()}/data/inbox")) for app in APPS},
            routing_file=Path(e.get("ROUTING_FILE", "./routing.toml")).resolve(),
            poll_seconds=float(e.get("POLL_SECONDS", "2")),
            processing_seconds=float(e.get("MAIL_PROCESSING_SECONDS", "5")),
            pickup_seconds=float(e.get("MAIL_PICKUP_SECONDS", "0")),
            arrival_seconds=float(e.get("MAIL_ARRIVAL_SECONDS", "0")),
            port=int(e.get("PORT", "8004")),
            public_url=e.get("PUBLIC_URL", f"http://localhost:{e.get('PORT', '8004')}").rstrip("/"),
            db_path=Path(e.get("DB_PATH", str(Path(e.get("MAILBOX_DIR", "./data/mailbox")).parent / "mailhandler.db"))).resolve(),
            horizon_url=(e.get("HORIZON_URL") or "").rstrip("/") or None,
            horizon_api_key=e.get("HORIZON_API_KEY") or None,
            horizon_public_url=(e.get("HORIZON_PUBLIC_URL") or e.get("HORIZON_URL") or "").rstrip("/") or None,
            users=_parse_users(e.get("APP_USERS", "")),
            session_secret=e.get("SESSION_SECRET") or secrets.token_urlsafe(32),
            demo_mode=e.get("DEMO_MODE", "false").lower() == "true",
            demo_control_token=e.get("DEMO_CONTROL_TOKEN") or None,
            inbox_token=e.get("INBOX_TOKEN") or None,
        )

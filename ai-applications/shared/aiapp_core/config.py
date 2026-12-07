"""Settings, read from environment variables (see each app's .env.example)."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path


@dataclass(frozen=True)
class User:
    email: str
    name: str
    password: str


def _parse_users(raw: str) -> dict[str, User]:
    """APP_USERS="email|Name|password;email|Name|password"."""
    users: dict[str, User] = {}
    for entry in filter(None, (e.strip() for e in raw.split(";"))):
        parts = entry.split("|")
        if len(parts) != 3:
            raise ValueError(f"APP_USERS entry must be 'email|Name|password': {entry!r}")
        email, name, password = (p.strip() for p in parts)
        users[email.lower()] = User(email.lower(), name, password)
    return users


@dataclass(frozen=True)
class Settings:
    port: int
    public_url: str  # how employees reach this app; used in the link sent to Horizon
    data_dir: Path
    horizon_url: str | None  # how this app reaches Horizon's API
    horizon_api_key: str | None
    poll_seconds: float
    reader: str  # "auto" | "claude" | "dummy"
    claude_model: str
    claude_effort: str
    users: dict[str, User] = field(default_factory=dict)
    session_secret: str = ""
    session_secret_is_random: bool = False
    # How employees' browsers reach Horizon (for the "← Horizon" link). Differs from
    # horizon_url in Docker, where the app calls http://horizon:3000 but the browser
    # uses http://localhost:3000.
    horizon_public_url: str | None = None
    # POST /inbox: the mail handler hands PDFs over by HTTP with this token
    # (Kubernetes: no shared folders between pods). Empty = endpoint off.
    inbox_token: str | None = None
    # Every PDF must come through the mailbox: PDFs without the mail handler's
    # note are rejected (see mailsource.py).
    mail_only: bool = True
    # Demo mode: the dummy reader takes a few seconds (like a real read),
    # one-click login, and Horizon's demo controls can pause and reset the app.
    demo_mode: bool = False
    demo_control_token: str | None = None
    demo_read_seconds: tuple[float, float] = (8.0, 22.0)
    # How many PDFs the app reads at the same time; the rest wait in Staging.
    read_workers: int = 2

    @property
    def inbox_dir(self) -> Path:
        return self.data_dir / "inbox"

    @property
    def processing_dir(self) -> Path:
        return self.data_dir / "processing"

    @property
    def done_dir(self) -> Path:
        return self.data_dir / "done"

    @property
    def rejected_dir(self) -> Path:
        return self.data_dir / "rejected"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    def ensure_dirs(self) -> None:
        for d in (self.inbox_dir, self.processing_dir, self.done_dir, self.rejected_dir):
            d.mkdir(parents=True, exist_ok=True)

    def use_claude(self) -> bool:
        if self.demo_mode:
            return False  # demo mode always uses dummy data
        if self.reader == "claude":
            return True
        if self.reader == "dummy":
            return False
        # auto: Claude when an API credential is in the environment.
        return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))

    @classmethod
    def from_env(cls, default_port: int, env: dict[str, str] | None = None) -> "Settings":
        e = os.environ if env is None else env
        port = int(e.get("PORT", default_port))
        secret = e.get("SESSION_SECRET", "")
        reader = e.get("AI_READER", "auto").lower()
        reader = {"mock": "dummy"}.get(reader, reader)  # "mock" is the old name
        if reader not in ("auto", "claude", "dummy"):
            raise ValueError("AI_READER must be auto, claude or dummy")
        return cls(
            port=port,
            public_url=e.get("PUBLIC_URL", f"http://localhost:{port}").rstrip("/"),
            data_dir=Path(e.get("DATA_DIR", "./data")).resolve(),
            horizon_url=(e.get("HORIZON_URL") or "").rstrip("/") or None,
            horizon_api_key=e.get("HORIZON_API_KEY") or None,
            poll_seconds=float(e.get("POLL_SECONDS", "5")),
            read_workers=max(1, int(e.get("READ_WORKERS", "2"))),
            reader=reader,
            claude_model=e.get("CLAUDE_MODEL", "claude-opus-5-5"),
            claude_effort=e.get("CLAUDE_EFFORT", "medium"),
            users=_parse_users(e.get("APP_USERS", "")),
            session_secret=secret or secrets.token_urlsafe(32),
            session_secret_is_random=not secret,
            demo_mode=e.get("DEMO_MODE", "false").lower() == "true",
            demo_control_token=e.get("DEMO_CONTROL_TOKEN") or None,
            mail_only=e.get("MAIL_ONLY", "true").lower() != "false",
            horizon_public_url=(e.get("HORIZON_PUBLIC_URL") or e.get("HORIZON_URL") or "").rstrip("/") or None,
            inbox_token=e.get("INBOX_TOKEN") or None,
        )


def load_env_file(path: Path = Path(".env")) -> None:
    """Loads KEY=value lines from a .env file. Variables already set in the
    environment win, so a deployment can override anything."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(key.strip(), value)

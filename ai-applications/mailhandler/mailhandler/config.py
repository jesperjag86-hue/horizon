"""Settings and routing rules."""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

APPS = ("HIRO", "HIPPO", "HORSE")


@dataclass(frozen=True)
class Rules:
    allowed_sender_domains: tuple[str, ...] = ()
    addresses: dict[str, str] = field(default_factory=dict)  # recipient -> HIRO | POLICY
    senders: dict[str, str] = field(default_factory=dict)  # sender domain -> HIRO | POLICY
    keywords: dict[str, tuple[str, ...]] = field(default_factory=dict)  # HIRO | POLICY | COMPARISON -> words

    @classmethod
    def load(cls, path: Path) -> "Rules":
        data = tomllib.loads(path.read_text())
        return cls(
            allowed_sender_domains=tuple(d.lower() for d in data.get("allowed_sender_domains", [])),
            addresses={k.lower(): v.upper() for k, v in data.get("addresses", {}).items()},
            senders={k.lower(): v.upper() for k, v in data.get("senders", {}).items()},
            keywords={k.upper(): tuple(w.lower() for w in v) for k, v in data.get("keywords", {}).items()},
        )


@dataclass(frozen=True)
class Settings:
    generate_mail: bool
    mail_every_seconds: float
    mailbox_dir: Path
    inboxes: dict[str, Path]
    routing_file: Path
    poll_seconds: float

    @property
    def new_dir(self) -> Path:
        return self.mailbox_dir / "new"

    def ensure_dirs(self) -> None:
        for name in ("new", "processed", "needs-routing", "rejected"):
            (self.mailbox_dir / name).mkdir(parents=True, exist_ok=True)
        for inbox in self.inboxes.values():
            inbox.mkdir(parents=True, exist_ok=True)

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> "Settings":
        e = os.environ if env is None else env
        return cls(
            generate_mail=e.get("GENERATE_MAIL", "true").lower() == "true",
            mail_every_seconds=float(e.get("MAIL_EVERY_SECONDS", "30")),
            mailbox_dir=Path(e.get("MAILBOX_DIR", "./data/mailbox")).resolve(),
            inboxes={app: Path(e.get(f"{app}_INBOX", f"../{app.lower()}/data/inbox")).resolve() for app in APPS},
            routing_file=Path(e.get("ROUTING_FILE", "./routing.toml")).resolve(),
            poll_seconds=float(e.get("POLL_SECONDS", "2")),
        )

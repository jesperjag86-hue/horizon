"""Run with: uv run mailhandler   (reads .env in this folder, if present)"""

from __future__ import annotations

import logging
import random
import signal
import threading
import time

from aiapp_core.config import load_env_file

from .config import Rules, Settings
from .fakemail import deliver_fake_mail
from .handler import handle_mailbox

log = logging.getLogger("mailhandler")


def run() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    load_env_file()
    settings = Settings.from_env()
    settings.ensure_dirs()
    rules = Rules.load(settings.routing_file)
    rand = random.Random()
    log.info("Mailbox %s; inboxes: %s", settings.mailbox_dir, ", ".join(f"{a} → {p}" for a, p in settings.inboxes.items()))
    if settings.generate_mail:
        log.info("Fake incoming mail: about one every %ss", int(settings.mail_every_seconds))
    else:
        log.info("Fake incoming mail is off: drop .eml files into %s", settings.new_dir)

    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    next_mail = time.time() + 3
    try:
        while not stop.is_set():
            if settings.generate_mail and time.time() >= next_mail:
                mail = deliver_fake_mail(settings.new_dir, rand)
                log.info("New mail (%s): %s", mail.kind, mail.subject)
                interval = settings.mail_every_seconds
                next_mail = time.time() + rand.uniform(0.5 * interval, 1.5 * interval)
            handle_mailbox(settings, rules)
            stop.wait(settings.poll_seconds)
    except KeyboardInterrupt:
        pass
    log.info("Mail handler stopped")

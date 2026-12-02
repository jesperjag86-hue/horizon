from __future__ import annotations

import json
import random
from email.message import EmailMessage
from pathlib import Path

import pytest

from aiapp_core import inbox
from aiapp_core.pdfgen import settle
from aiapp_core.reader import pdf_title
from mailhandler.config import Rules, Settings
from mailhandler.fakemail import MIX, deliver_fake_mail, make_mail
from mailhandler.handler import handle_mailbox
from mailhandler.router import Attachment, is_pair, route

RULES = Rules.load(Path(__file__).parent.parent / "routing.toml")


def settings(tmp_path: Path) -> Settings:
    s = Settings.from_env({
        "MAILBOX_DIR": str(tmp_path / "mailbox"),
        "HIRO_INBOX": str(tmp_path / "hiro"), "HIPPO_INBOX": str(tmp_path / "hippo"), "HORSE_INBOX": str(tmp_path / "horse"),
    })
    s.ensure_dirs()
    return s


def mail(sender: str, to: str, subject: str, files: list[str]) -> EmailMessage:
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = sender, to, subject
    m.set_content("x")
    for f in files:
        m.add_attachment(b"%PDF-1.4", maintype="application", subtype="pdf", filename=f)
    return m


# ---------- every kind of fake mail is routed as the plan says ----------

@pytest.mark.parametrize("seed", range(5))
def test_fake_mails_are_routed_as_planned(seed: int):
    rand = random.Random(seed)
    expected = {"invoice": ("routed", {"HIRO"}), "policy": ("routed", {"HIPPO"}), "renewal": ("routed", {"HORSE"}),
                "unclear": ("needs-routing", set()), "unknown_sender": ("rejected", set())}
    for kind in MIX:
        d = route(make_mail(kind, rand), RULES)
        assert (d.outcome, {x.app for x in d.deliveries}) == expected[kind], kind


def test_renewal_goes_to_horse_as_one_task_with_the_old_policy_first():
    d = route(make_mail("renewal", random.Random(3)), RULES)
    assert len(d.deliveries) == 1
    assert [f.name[-9:] for f in d.deliveries[0].files] == ["_2025.pdf", "_2026.pdf"]


def test_two_invoices_in_one_mail_become_two_hiro_tasks():
    d = route(mail("Fjordtech <b@fjordtech.test>", "invoices@company.test", "Invoices", ["a.pdf", "b.pdf"]), RULES)
    assert [x.app for x in d.deliveries] == ["HIRO", "HIRO"]


# ---------- the rules, one by one ----------

def test_receiving_address_wins():
    d = route(mail("X <x@broker.test>", "invoices@company.test", "Policy", ["p.pdf"]), RULES)
    assert d.deliveries[0].app == "HIRO" and d.reason == "sent to invoices@company.test"


def test_known_sender_when_sent_to_the_catch_all():
    d = route(mail("X <x@broker.test>", "ai@company.test", "Documents", ["doc.pdf"]), RULES)
    assert d.deliveries[0].app == "HIPPO" and "known sender" in d.reason


def test_keywords_when_nothing_else_decides():
    d = route(mail("X <x@company.test>", "ai@company.test", "Faktura 77", ["doc.pdf"]), RULES)
    assert d.deliveries[0].app == "HIRO" and "keyword" in d.reason


def test_comparison_word_with_two_pdfs_goes_to_horse():
    d = route(mail("X <x@broker.test>", "policies@company.test", "Renewal Hansen", ["a.pdf", "b.pdf"]), RULES)
    assert d.deliveries[0].app == "HORSE"


def test_no_pdf_and_unknown_sender():
    assert route(mail("X <x@company.test>", "ai@company.test", "Hello", []), RULES).outcome == "needs-routing"
    assert route(mail("X <x@evil.test>", "invoices@company.test", "Invoice", ["i.pdf"]), RULES).outcome == "rejected"


def test_is_pair():
    a = lambda n: Attachment(n, b"")  # noqa: E731
    assert is_pair([a("x_2025.pdf"), a("x_2026.pdf")])
    assert is_pair([a("x_old.pdf"), a("x_new.pdf")])
    assert not is_pair([a("x_2025.pdf"), a("y_2026.pdf")])
    assert not is_pair([a("x.pdf")])


# ---------- end to end: mailbox -> AI app inboxes, picked up by the apps' own scanner ----------

def test_mailbox_to_the_apps_inboxes(tmp_path: Path):
    s = settings(tmp_path)
    rand = random.Random(7)
    for kind in MIX:
        deliver_fake_mail(s.new_dir, rand, kind=kind)
    handled = handle_mailbox(s, RULES)
    assert sorted(h.decision.outcome for h in handled) == sorted(
        ["routed", "routed", "routed", "needs-routing", "rejected"])

    # The mails are filed, and nothing is left in new/
    assert list(s.new_dir.glob("*.eml")) == []
    assert len(list((s.mailbox_dir / "processed").glob("*.eml"))) == 3
    assert len(list((s.mailbox_dir / "needs-routing").glob("*.eml"))) == 1
    assert len(list((s.mailbox_dir / "rejected").glob("*.eml"))) == 1
    log = [json.loads(line) for line in (s.mailbox_dir / "routing-log.jsonl").read_text().splitlines()]
    assert len(log) == 5 and {e["outcome"] for e in log} == {"routed", "needs-routing", "rejected"}

    # The AI apps' own inbox scanner picks the PDFs up (once they have settled)
    for app, per_job in (("hiro", 1), ("hippo", 1), ("horse", 2)):
        for p in (tmp_path / app).rglob("*.pdf"):
            settle(p)
        items, rejected = inbox.scan(tmp_path / app, per_job)
        assert items and not rejected, app
        for item in items:
            # The PDF title is there for the dummy reader (and the real content for Claude)
            assert all(pdf_title(f) for f in item.files)
    horse_items, _ = inbox.scan(tmp_path / "horse", 2)
    assert [f.name[-9:] for f in horse_items[0].files] == ["_2025.pdf", "_2026.pdf"]


def test_nothing_half_written_is_ever_visible_to_the_apps(tmp_path: Path):
    s = settings(tmp_path)
    deliver_fake_mail(s.new_dir, random.Random(1), kind="renewal")
    handle_mailbox(s, RULES)
    assert not any(p.name.startswith(".") for p in (tmp_path / "horse").iterdir())


def test_a_broken_mail_is_moved_aside(tmp_path: Path):
    s = settings(tmp_path)
    (s.new_dir / "broken.eml").write_bytes(b"\xff\xfe not a mail")
    handled = handle_mailbox(s, RULES)
    # A mail without parseable headers or attachments cannot be routed automatically.
    assert not list(s.new_dir.glob("*.eml"))
    assert (s.mailbox_dir / "needs-routing" / "broken.eml").exists() or (s.mailbox_dir / "rejected" / "broken.eml").exists()
    assert all(h.decision.outcome != "routed" for h in handled)

from __future__ import annotations

import json
import random
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from pathlib import Path

import pytest

from aiapp_core import inbox
from aiapp_core.pdfgen import settle
from aiapp_core.reader import pdf_title
from mailhandler.config import Rules, Settings
from mailhandler.fakemail import MIX, deliver_fake_mail, make_mail
from mailhandler.service import MailHandler
from aiapp_core.testing import FakeHorizon
from mailhandler.router import Attachment, is_pair, route

RULES = Rules.load(Path(__file__).parent.parent / "routing.toml")


def settings(tmp_path: Path, **extra: str) -> Settings:
    s = Settings.from_env({
        "MAILBOX_DIR": str(tmp_path / "mailbox"),
        "HIRO_INBOX": str(tmp_path / "hiro"), "HIPPO_INBOX": str(tmp_path / "hippo"), "HORSE_INBOX": str(tmp_path / "horse"), "HARE_INBOX": str(tmp_path / "hare"),
        "PUBLIC_URL": "http://mail.test", "HORIZON_URL": "http://horizon.test", "HORIZON_API_KEY": "hz_mail",
        "APP_USERS": "anna@horizon.demo|Anna Jensen|demo", "SESSION_SECRET": "x",
        "MAIL_PROCESSING_SECONDS": "0", **extra,
    })
    s.ensure_dirs()
    return s


def handle_mailbox(s: Settings, rules: Rules, fake: FakeHorizon | None = None):
    return MailHandler(s, rules, fake or FakeHorizon()).handle_mailbox()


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
                "question": ("routed", {"HARE"}), "unclear": ("needs-routing", set()), "unknown_sender": ("rejected", set())}
    for kind in MIX:
        d = route(make_mail(kind, rand), RULES)
        assert (d.outcome, {x.app for x in d.deliveries}) == expected[kind], kind


def test_invoice_mails_attach_the_real_sample_invoices_with_their_answers():
    from mailhandler.fakemail import SAMPLE_INVOICE_DIR, SAMPLE_INVOICES

    seen = set()
    for seed in range(30):
        d = route(make_mail("invoice", random.Random(seed)), RULES)
        assert d.outcome == "routed" and [x.app for x in d.deliveries] == ["HIRO"]
        (attached,) = d.deliveries[0].files
        sample = SAMPLE_INVOICE_DIR / attached.name
        assert attached.data == sample.read_bytes()  # the real PDF, not a one-line one
        assert set(json.loads(sample.with_suffix(".json").read_text())) >= {"invoice_date", "due_date", "total"}
        seen.add(attached.name)
    assert seen == {f for _, _, f in SAMPLE_INVOICES}  # all three are used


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
    assert sorted(h.status for h in handled) == sorted(
        ["routed", "routed", "routed", "routed", "needs-routing", "rejected"])

    # The mails are filed, and nothing is left in new/
    assert list(s.new_dir.glob("*.eml")) == []
    assert len(list((s.mailbox_dir / "processed").glob("*.eml"))) == 4
    assert len(list((s.mailbox_dir / "needs-routing").glob("*.eml"))) == 1
    assert len(list((s.mailbox_dir / "rejected").glob("*.eml"))) == 1
    log = [json.loads(line) for line in (s.mailbox_dir / "routing-log.jsonl").read_text().splitlines()]
    assert len(log) == 6 and {e["outcome"] for e in log} == {"routed", "needs-routing", "rejected"}

    # The AI apps' own inbox scanner picks the PDFs up (once they have settled)
    for app, per_job, types in (("hiro", 1, (".pdf",)), ("hippo", 1, (".pdf",)), ("horse", 2, (".pdf",)), ("hare", 1, (".txt",))):
        for p in (tmp_path / app).rglob("*.*"):
            settle(p)
        items, rejected = inbox.scan(tmp_path / app, per_job, types=types)
        assert items and not rejected, app
        for item in items:
            # The PDF title is there for the dummy reader (and the real content for Claude); HARE gets text
            assert all(f.read_text().startswith("From: ") if app == "hare" else pdf_title(f) for f in item.files)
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
    assert all(h.status != "routed" for h in handled)


# ---------- "Needs routing": a task in Horizon, routed by a person on the mail handler's page ----------

def test_every_mail_is_a_task_in_horizon_from_its_arrival(tmp_path: Path):
    """Mailbox -> Processing -> routed (DONE: the AI apps' tasks take over) or FAILED (needs routing)."""
    s = settings(tmp_path)
    fake = FakeHorizon()
    mh = MailHandler(s, RULES, fake)
    deliver_fake_mail(s.new_dir, random.Random(2), kind="unclear")
    deliver_fake_mail(s.new_dir, random.Random(3), kind="invoice")
    mails = mh.handle_mailbox()

    unclear = next(m for m in mails if m.status == "needs-routing")
    routed = next(m for m in mails if m.status == "routed")
    calls = {}
    for method, url, body in fake.calls:
        ext = body.get("externalId") or url.rsplit("/", 1)[-1]
        calls.setdefault(ext, []).append((method, body["status"]))
    assert calls[f"mail-{unclear.id}"] == [("POST", "RECEIVED"), ("PATCH", "PROCESSING"), ("PATCH", "FAILED")]
    # Routed: the AI app takes the card over (its task names the mail), so nothing more from here.
    assert calls[f"mail-{routed.id}"] == [("POST", "RECEIVED"), ("PATCH", "PROCESSING")]

    post = next(b for m, u, b in fake.calls if m == "POST" and b["externalId"] == f"mail-{unclear.id}")
    assert post["resultUrl"] == f"http://mail.test/mails/{unclear.id}" and post["title"] == "Scanned documents"


def test_the_mail_handler_works_on_one_mail_at_a_time(tmp_path: Path):
    """Mails wait in the mailbox while the one before them is being processed."""
    s = settings(tmp_path, MAIL_PROCESSING_SECONDS="5")
    mh = MailHandler(s, RULES, FakeHorizon())
    first = deliver_fake_mail(s.new_dir, random.Random(1), kind="invoice")
    second = deliver_fake_mail(s.new_dir, random.Random(2), kind="policy")
    import os
    os.utime(first.path, (1, 1))  # first is the older one
    t0 = datetime.now(UTC)
    mh.handle_mailbox(now=t0)
    assert [mh.get(first.path.stem).status, mh.get(second.path.stem).status] == ["processing", "received"]
    mh.handle_mailbox(now=t0 + timedelta(seconds=5))  # first is routed; second is picked up
    assert [mh.get(first.path.stem).status, mh.get(second.path.stem).status] == ["routed", "processing"]
    mh.handle_mailbox(now=t0 + timedelta(seconds=10))
    assert mh.get(second.path.stem).status == "routed"


def test_a_new_mail_waits_in_the_mailbox_then_is_processed(tmp_path: Path):
    s = settings(tmp_path, MAIL_PICKUP_SECONDS="3", MAIL_PROCESSING_SECONDS="5")
    mh = MailHandler(s, RULES, FakeHorizon())
    deliver_fake_mail(s.new_dir, random.Random(1), kind="invoice")
    t0 = datetime.now(UTC)
    assert mh.handle_mailbox(now=t0) == []
    mail = mh.list()[0]
    assert mail.status == "received"
    mh.handle_mailbox(now=t0 + timedelta(seconds=4))
    assert mh.get(mail.id).status == "processing"
    assert mh.handle_mailbox(now=t0 + timedelta(seconds=9))[0].status == "routed"


def test_a_rejected_mail_can_be_dismissed(tmp_path: Path):
    s = settings(tmp_path)
    fake = FakeHorizon()
    mh = MailHandler(s, RULES, fake)
    deliver_fake_mail(s.new_dir, random.Random(1), kind="unknown_sender")
    mail = mh.handle_mailbox()[0]
    assert mail.status == "rejected"
    failed = fake.calls[-1][2]
    assert failed["status"] == "FAILED" and failed["result"].startswith("Rejected:")
    with pytest.raises(ValueError):
        mh.route_by_hand(mail.id, "HIRO", "anna@horizon.demo")
    assert mh.route_by_hand(mail.id, None, "anna@horizon.demo").status == "dismissed"
    mh.horizon.flush()
    assert fake.calls[-1][2] == {"status": "DONE", "completedBy": "anna@horizon.demo"}


def test_routing_by_hand_hands_the_pdf_over_and_the_app_takes_the_card(tmp_path: Path):
    s = settings(tmp_path)
    fake = FakeHorizon()
    mh = MailHandler(s, RULES, fake)
    deliver_fake_mail(s.new_dir, random.Random(4), kind="unclear")
    mail = mh.handle_mailbox()[0]

    with pytest.raises(ValueError, match="HORSE compares two PDFs"):
        mh.route_by_hand(mail.id, "HORSE", "anna@horizon.demo")
    done = mh.route_by_hand(mail.id, "HIPPO", "anna@horizon.demo")
    mh.horizon.flush()

    assert done.status == "routed-by-hand" and done.apps == ["HIPPO"] and done.handled_by == "anna@horizon.demo"
    assert [p.name for p in (tmp_path / "hippo").glob("*.pdf")] == mail.attachments
    # HIPPO takes the card over from Failure; the mail handler doesn't complete it.
    assert all(b.get("status") != "DONE" for _, _, b in fake.calls)
    assert (s.mailbox_dir / "processed" / f"{mail.id}.eml").exists()
    with pytest.raises(ValueError):
        mh.route_by_hand(mail.id, "HIRO", "anna@horizon.demo")  # already routed
    assert mh.stats()["by_hand"] == 1


def test_not_relevant_completes_the_task_without_handing_anything_over(tmp_path: Path):
    s = settings(tmp_path)
    fake = FakeHorizon()
    mh = MailHandler(s, RULES, fake)
    deliver_fake_mail(s.new_dir, random.Random(5), kind="unclear")
    mail = mh.handle_mailbox()[0]
    done = mh.route_by_hand(mail.id, None, "anna@horizon.demo")
    mh.horizon.flush()
    assert done.status == "dismissed" and not list((tmp_path / "hiro").glob("*.pdf"))
    assert fake.calls[-1][2]["status"] == "DONE"


# ---------- the web page ----------

def test_mailbox_page_and_routing_through_the_page(tmp_path: Path):
    from fastapi.testclient import TestClient
    from mailhandler.web import create_app

    s = settings(tmp_path, DEMO_MODE="true", DEMO_CONTROL_TOKEN="t")
    fake = FakeHorizon()
    app = create_app(s, RULES, sender=fake, start_loop=False)
    deliver_fake_mail(s.new_dir, random.Random(6), kind="unclear")
    deliver_fake_mail(s.new_dir, random.Random(6), kind="renewal")
    app.state.mh.handle_mailbox()
    unclear = next(m for m in app.state.mh.list() if m.status == "needs-routing")

    with TestClient(app) as client:
        assert client.get("/", follow_redirects=False).status_code == 303  # login needed
        # The link from Horizon logs the demo user in and opens the mail at once.
        r = client.get(f"/mails/{unclear.id}?demo_user=anna@horizon.demo", follow_redirects=False)
        assert r.headers["location"] == f"/mails/{unclear.id}"
        page = client.get(f"/mails/{unclear.id}").text
        assert "Which AI app should handle this mail?" in page and "Not relevant" in page
        box = client.get("/").text
        assert "Needs routing" in box and "HORSE" in box and "Renewal:" in box
        client.post(f"/mails/{unclear.id}/route", data={"app_name": "HIRO"})
        assert "Routed to HIRO by anna@horizon.demo" in client.get(f"/mails/{unclear.id}").text
        # Demo controls from Horizon
        assert client.post("/demo/new-task", headers={"x-demo-token": "t"}).json()["started"]
        assert client.post("/demo/pause", headers={"x-demo-token": "wrong"}).status_code == 403
        started = client.post("/demo/reset", headers={"x-demo-token": "t"}).json()["started"]
        assert app.state.mh.list() == []  # the old mail is gone...
        # ...and the starting mails arrive one by one, not all at once.
        assert len(started) == 30 and list(s.new_dir.glob("*.eml")) == []
        loop = app.state.loop
        loop.run_once()
        assert len(app.state.mh.list()) == 1 and len(loop.queue) == 29
        loop.run_once()
        assert len(app.state.mh.list()) == 1  # the next one waits its turn
        assert client.get("/health").json()["app"] == "MAIL"


def test_a_new_mail_shows_as_processing_before_it_is_routed(tmp_path: Path):
    from datetime import UTC, datetime, timedelta

    s = settings(tmp_path, MAIL_PROCESSING_SECONDS="5")
    mh = MailHandler(s, RULES, FakeHorizon())
    fake = deliver_fake_mail(s.new_dir, random.Random(1), kind="invoice")
    t0 = datetime.now(UTC)

    assert mh.handle_mailbox(now=t0) == []  # nothing routed yet
    mail = mh.get(fake.path.stem)
    assert mail.status == "processing" and mail.subject == fake.subject
    assert fake.path.exists() and not list((tmp_path / "hiro").glob("*.pdf"))  # not moved yet
    assert mh.stats()["processing"] == 1

    assert mh.handle_mailbox(now=t0 + timedelta(seconds=3)) == []  # still processing
    routed = mh.handle_mailbox(now=t0 + timedelta(seconds=5))
    assert [m.status for m in routed] == ["routed"]
    assert routed[0].received_at == mail.received_at  # keeps the time it arrived
    assert list((tmp_path / "hiro").glob("*.pdf"))
    assert mh.stats()["processing"] == 0


# ---------- hand-over over HTTP (Kubernetes) ----------

def test_handing_over_by_http_to_a_real_ai_app(tmp_path: Path, monkeypatch):
    """The mail handler POSTs the PDF + note to HIRO's /inbox; HIRO reads it with its source."""
    from fastapi.testclient import TestClient
    import mailhandler.handler as handler
    import mailhandler.service as service
    from aiapp_core import create_app
    from aiapp_core.pdfgen import settle as _settle
    from aiapp_core.testing import make_settings as app_settings
    from aiapp_core.spec import AppSpec, DisplayRow
    from pydantic import BaseModel

    class D(BaseModel):
        title: str

    hiro_spec = AppSpec(name="HIRO", tagline="", color="#000", files_per_job=1, file_roles=(),
                        task_description=lambda f: "Read", output_model=D, system_prompt="", user_prompt="",
                        dummy_read=lambda t: D(title=t[0]), summarize=lambda d: d.title,
                        display=lambda d: [DisplayRow("t", d.title)], store_target="x", store_label="Store",
                        stored_text="ok")
    hiro_settings = app_settings(tmp_path / "hiro-app", inbox_token="tok")
    hiro = create_app(hiro_spec, hiro_settings, sender=FakeHorizon(), start_worker=False)
    client = TestClient(hiro)

    def post(url, token, files, note):  # instead of urllib: the same request through the test client
        assert url == "http://hiro.test/inbox"
        r = client.post("/inbox", files=[("files", (n, d, "application/pdf")) for n, d in files],
                        data={"note": json.dumps(note)}, headers={"Authorization": f"Bearer {token}"})
        if r.status_code != 200:
            raise handler.DeliveryError(r.text)
        return r.json()["placed"]

    monkeypatch.setattr(handler, "post_to_inbox", post)
    monkeypatch.setattr(service, "reachable", lambda target: True)

    s = settings(tmp_path, HIRO_INBOX="http://hiro.test/inbox", INBOX_TOKEN="tok")
    mh = MailHandler(s, RULES, FakeHorizon())
    deliver_fake_mail(s.new_dir, random.Random(1), kind="invoice")
    mail = mh.handle_mailbox()[0]
    assert mail.status == "routed"

    for p in hiro_settings.inbox_dir.rglob("*"):
        _settle(p)
    hiro.state.worker.run_once(wait=True)
    job = hiro.state.db.list_jobs()[0]
    assert job.source["mail_id"] == mail.id and job.source["subject"] == mail.subject


def test_an_unreachable_app_keeps_the_mail_running(tmp_path: Path, monkeypatch):
    import mailhandler.service as service

    monkeypatch.setattr(service, "reachable", lambda target: False)
    s = settings(tmp_path, HIRO_INBOX="http://hiro.test/inbox", INBOX_TOKEN="tok")
    mh = MailHandler(s, RULES, FakeHorizon())
    fake = deliver_fake_mail(s.new_dir, random.Random(1), kind="invoice")
    assert mh.handle_mailbox() == []
    assert fake.path.exists() and mh.get(fake.path.stem).status == "processing"  # tried again next round


def test_the_starting_mails_are_30_examples_of_every_kind():
    from collections import Counter
    from mailhandler.web import Loop

    assert Counter(Loop.STARTING_MAILS) == {"invoice": 10, "policy": 7, "renewal": 4, "question": 5, "unclear": 2, "unknown_sender": 2}
    assert len(set(Loop.STARTING_MAILS[:5])) >= 4  # varied from the start


def test_the_starting_mails_can_arrive_faster_than_the_handler_keeps_up(tmp_path: Path):
    from mailhandler.web import Loop

    keeps_up = Loop(MailHandler(settings(tmp_path / "a", MAIL_PICKUP_SECONDS="2", MAIL_PROCESSING_SECONDS="3"), RULES, FakeHorizon()), generate=False)
    assert keeps_up.gap_seconds == 5
    faster = Loop(MailHandler(settings(tmp_path / "b", MAIL_ARRIVAL_SECONDS="2", MAIL_PROCESSING_SECONDS="3"), RULES, FakeHorizon()), generate=False)
    assert faster.gap_seconds == 2


def test_a_customer_question_goes_to_hare_as_plain_text(tmp_path: Path):
    """No attachment: the mail itself is the question. HARE gets it as text, not converted to a PDF."""
    from mailhandler.fakemail import QUESTIONS

    msg = make_mail("question", random.Random(3))
    d = route(msg, RULES)
    assert d.outcome == "routed" and [x.app for x in d.deliveries] == ["HARE"]
    question = d.deliveries[0].files[0]
    assert question.name.startswith("question_") and question.name.endswith(".txt")
    text = question.data.decode("utf-8")
    assert not question.data.startswith(b"%PDF")
    assert f"From: {msg['From']}" in text and f"Subject: {msg['Subject']}" in text
    assert msg["Subject"] in {q[0] for q in QUESTIONS}
    assert any(q[1].splitlines()[-1] in text for q in QUESTIONS)  # the customer's own words
    # Routing it by hand to HARE works too, although the mail has no PDF attachment.
    s = settings(tmp_path / "mh")
    mh = MailHandler(s, RULES, FakeHorizon())
    deliver_fake_mail(s.new_dir, random.Random(4), kind="unclear")
    mail = mh.handle_mailbox()[0]
    assert mh.route_by_hand(mail.id, "HARE", "anna@horizon.demo").apps == ["HARE"]

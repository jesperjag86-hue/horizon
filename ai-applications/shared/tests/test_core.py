"""Tests of the shared core with a tiny made-up app."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import BaseModel

from aiapp_core import AppSpec, DisplayRow, create_app
from aiapp_core.horizon import Horizon, HttpResponse
from aiapp_core.inbox import order_pair, scan
from aiapp_core.reader import ClaudeReader, DummyReader, ReadError, pdf_title
from aiapp_core.testing import FakeHorizon, deliver_by_mail, make_pdf, make_settings as _settings, settle


class Data(BaseModel):
    words: int
    issues: list[str]


def spec(files_per_job: int = 1) -> AppSpec[Data]:
    return AppSpec(
        name="TEST",
        tagline="Test app",
        color="#000",
        files_per_job=files_per_job,
        file_roles=("old", "new"),
        task_description=lambda files: f"Read {', '.join(files)}",
        output_model=Data,
        system_prompt="system",
        user_prompt="Read it.",
        dummy_read=lambda titles: Data(words=len(titles[0].split()), issues=[]),
        summarize=lambda d: f"{d.words} words.",
        display=lambda d: [DisplayRow("Words", str(d.words))],
        store_target="test_target",
        store_label="Store it",
        stored_text="Stored.",
    )


# ---------- inbox ----------

def test_inbox_waits_until_a_file_has_settled(tmp_path: Path):
    inbox = tmp_path / "inbox"
    make_pdf(inbox / "fresh.pdf", age_seconds=0)
    make_pdf(inbox / "old.pdf", age_seconds=60)
    items, rejected = scan(inbox, 1)
    assert [i.files[0].name for i in items] == ["old.pdf"]
    assert rejected == []


def test_inbox_rejects_non_pdfs_and_wrong_folder_contents(tmp_path: Path):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    note = inbox / "note.txt"
    note.write_text("x")
    settle(note)
    make_pdf(inbox / "c" / "a.pdf")  # a folder with only one PDF waits
    for p in ("a", "b", "c"):
        make_pdf(inbox / "three" / f"{p}.pdf")
    items, rejected = scan(inbox, 1)
    assert [r[0].name for r in rejected] == ["note.txt"]
    items, rejected = scan(inbox, 2)
    assert items == []
    assert sorted(r[0].name for r in rejected) == ["note.txt", "three"]


def test_pairs_are_ordered_old_first():
    p = lambda n: Path(n)  # noqa: E731
    assert [f.name for f in order_pair([p("x_new.pdf"), p("x_old.pdf")])] == ["x_old.pdf", "x_new.pdf"]
    assert [f.name for f in order_pair([p("y_2026.pdf"), p("y_2025.pdf")])] == ["y_2025.pdf", "y_2026.pdf"]


# ---------- dummy reader: reads only the PDF title ----------

def test_pdf_title_comes_from_the_document_properties_first(tmp_path: Path):
    f = make_pdf(tmp_path / "scan_0001.pdf", text="Some first line", title="Invoice 4471 from Nordlys Office")
    assert pdf_title(f) == "Invoice 4471 from Nordlys Office"


def test_pdf_title_falls_back_to_the_first_line_of_text(tmp_path: Path):
    f = make_pdf(tmp_path / "scan_0002.pdf", text="Hansen Byg A/S property policy 2026")
    assert pdf_title(f) == "Hansen Byg A/S property policy 2026"


def test_pdf_title_falls_back_to_the_file_name(tmp_path: Path):
    f = make_pdf(tmp_path / "nordic_freight_cargo.pdf", text="")
    assert pdf_title(f) == "nordic_freight_cargo"


def test_dummy_reader_fails_like_a_real_reader_on_a_broken_pdf(tmp_path: Path):
    broken = tmp_path / "broken.pdf"
    broken.write_bytes(b"this is not a pdf")
    with pytest.raises(ReadError, match="not a readable PDF"):
        DummyReader().read(spec(), [broken])


def test_dummy_reader_makes_data_from_the_titles(tmp_path: Path):
    f = make_pdf(tmp_path / "x.pdf", title="three word title")
    assert DummyReader().read(spec(), [f]) == Data(words=3, issues=[])


def test_mock_is_still_accepted_as_the_old_name_for_dummy():
    from aiapp_core.config import Settings

    assert Settings.from_env(8000, {"AI_READER": "mock"}).reader == "dummy"
    assert Settings.from_env(8000, {"AI_READER": "dummy"}).use_claude() is False


# ---------- Horizon outbox ----------

def test_outbox_sends_in_order_and_retries_after_errors(tmp_path: Path):
    from aiapp_core.db import Database

    db = Database(tmp_path / "t.db")
    fake = FakeHorizon()
    h = Horizon(db, "http://h", "k", fake)
    h.task_started("e1", "a.pdf", "Read")
    h.task_ready("e1", "Done.", "http://ai/results/e1")

    fake.responses = [ConnectionError("down")]
    h.flush()
    assert fake.calls == []  # first call failed, second waits behind it
    assert db.outbox_counts() == {"pending": 2}

    h.flush()  # too early: the retry time has not come yet
    assert fake.calls == []
    h.flush(now=datetime.now(UTC) + timedelta(seconds=10))
    assert [c[0] for c in fake.calls] == ["POST", "PATCH"]
    assert fake.calls[1][2] == {"status": "READY", "result": "Done.", "resultUrl": "http://ai/results/e1"}
    assert db.outbox_counts() == {"sent": 2}


def test_outbox_treats_409_on_done_as_sent_and_drops_400(tmp_path: Path):
    from aiapp_core.db import Database

    db = Database(tmp_path / "t.db")
    fake = FakeHorizon()
    h = Horizon(db, "http://h", "k", fake)
    h.task_stored("e1", "anna@x")
    h.task_ready("e2", "x", "not a url")
    fake.responses = [HttpResponse(409, "already completed"), HttpResponse(400, "bad")]
    h.flush()
    assert db.outbox_counts() == {"sent": 1, "failed": 1}


def test_outbox_keeps_calls_when_the_key_is_wrong(tmp_path: Path):
    from aiapp_core.db import Database

    db = Database(tmp_path / "t.db")
    fake = FakeHorizon()
    h = Horizon(db, "http://h", "k", fake)
    h.task_started("e1", "a.pdf", "Read")
    fake.responses = [HttpResponse(401, "bad key")]
    h.flush()
    assert db.outbox_counts() == {"pending": 1}


def test_nothing_is_sent_without_horizon_settings(tmp_path: Path):
    from aiapp_core.db import Database

    db = Database(tmp_path / "t.db")
    fake = FakeHorizon()
    h = Horizon(db, None, None, fake)
    h.task_started("e1", "a.pdf", "Read")
    h.flush()
    assert fake.calls == [] and db.outbox_counts() == {"pending": 1}


# ---------- Claude reader (with a fake client: no real API calls) ----------

class FakeMessages:
    def __init__(self, response):
        self.response = response
        self.kwargs = None

    def parse(self, **kwargs):
        self.kwargs = kwargs
        return self.response


def fake_client(response):
    messages = FakeMessages(response)
    return SimpleNamespace(beta=SimpleNamespace(messages=messages)), messages


def response(stop_reason="end_turn", parsed=None):
    return SimpleNamespace(stop_reason=stop_reason, parsed_output=parsed, _request_id="req_1", model="claude-opus-5-5")


def test_claude_reader_sends_the_pdfs_and_returns_validated_data(tmp_path: Path):
    client, messages = fake_client(response(parsed=Data(words=3, issues=[])))
    old = make_pdf(tmp_path / "a_old.pdf")
    new = make_pdf(tmp_path / "a_new.pdf")
    data = ClaudeReader("claude-opus-5-5", "medium", client=client).read(spec(2), [old, new])
    assert data == Data(words=3, issues=[])

    k = messages.kwargs
    assert k["model"] == "claude-opus-5-5"
    assert k["output_format"] is Data
    assert k["output_config"] == {"effort": "medium"}
    assert k["fallbacks"] == "default" and k["betas"] == ["server-side-fallback-2026-07-01"]
    content = k["messages"][0]["content"]
    assert [b["type"] for b in content] == ["text", "document", "text", "document", "text"]
    assert content[0]["text"] == "File 1 (old): a_old.pdf"
    assert content[1]["source"]["media_type"] == "application/pdf"
    assert "\n" not in content[1]["source"]["data"]


@pytest.mark.parametrize(
    "stop_reason, parsed, message",
    [("refusal", None, "declined"), ("max_tokens", None, "too long"), ("end_turn", None, "expected data")],
)
def test_claude_reader_turns_bad_responses_into_read_errors(tmp_path: Path, stop_reason, parsed, message):
    client, _ = fake_client(response(stop_reason, parsed))
    with pytest.raises(ReadError, match=message):
        ClaudeReader("claude-opus-5-5", "medium", client=client).read(spec(), [make_pdf(tmp_path / "a.pdf")])


# ---------- full flow through the web app ----------

def login(client):
    r = client.post("/login", data={"email": "anna@horizon.demo", "password": "demo"}, follow_redirects=False)
    assert r.status_code == 303


def test_failed_read_is_reported_and_can_be_marked_handled(tmp_path: Path):
    from fastapi.testclient import TestClient

    class Broken:
        name = "mock"

        def read(self, spec, files):
            raise ReadError("the file is password protected")

    fake = FakeHorizon()
    settings = _settings(tmp_path)
    app = create_app(spec(), settings, reader=Broken(), sender=fake, start_worker=False)
    deliver_by_mail(settings.inbox_dir, [("locked.pdf", "x")])
    app.state.worker.run_once(wait=True)

    ready = fake.calls[-1][2]
    assert ready["status"] == "READY"
    assert ready["result"] == "Could not read the PDF: the file is password protected. Needs a manual check."

    with TestClient(app) as client:
        login(client)
        ext = app.state.db.list_jobs()[0].external_id
        assert "Mark as handled" in client.get(f"/results/{ext}").text
        client.post(f"/results/{ext}/store")
    app.state.horizon.flush()
    assert fake.calls[-1][2] == {"status": "DONE", "completedBy": "anna@horizon.demo"}


def test_pages_need_login_and_login_rejects_bad_passwords(tmp_path: Path):
    from fastapi.testclient import TestClient

    app = create_app(spec(), _settings(tmp_path), sender=FakeHorizon(), start_worker=False)
    with TestClient(app) as client:
        r = client.get("/results/x", follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == "/login?next=/results/x"
        r = client.post("/login", data={"email": "anna@horizon.demo", "password": "wrong"})
        assert "Wrong email or password." in r.text
        # The login page never redirects to another site.
        r = client.post(
            "/login", data={"email": "anna@horizon.demo", "password": "demo", "next": "//evil.example"},
            follow_redirects=False,
        )
        assert r.headers["location"] == "/"
        assert client.get("/health").json()["app"] == "TEST"



# ---------- every PDF must come through the mailbox ----------

def test_a_pdf_without_the_mail_handlers_note_is_rejected(tmp_path: Path):
    fake = FakeHorizon()
    settings = _settings(tmp_path)
    app = create_app(spec(), settings, sender=fake, start_worker=False)
    make_pdf(settings.inbox_dir / "dropped_by_hand.pdf")
    app.state.worker.run_once(wait=True)
    assert app.state.db.list_jobs() == []
    assert fake.calls == []  # nothing reaches Horizon
    assert any(p.name.endswith("dropped_by_hand.pdf") for p in settings.rejected_dir.iterdir())


def test_mail_only_can_be_turned_off(tmp_path: Path):
    settings = _settings(tmp_path, mail_only=False)
    app = create_app(spec(), settings, sender=FakeHorizon(), start_worker=False)
    make_pdf(settings.inbox_dir / "dropped_by_hand.pdf")
    app.state.worker.run_once(wait=True)
    assert [j.source for j in app.state.db.list_jobs()] == [None]


def test_the_note_is_not_mistaken_for_a_file_to_read(tmp_path: Path):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    deliver_by_mail(inbox, [("a.pdf", "x")])
    items, rejected = scan(inbox, 1)
    assert [i.files[0].name for i in items] == ["a.pdf"] and items[0].note is not None
    assert rejected == []


# ---------- hand-over over HTTP (POST /inbox, for Kubernetes) ----------

def test_post_inbox_accepts_a_pdf_with_its_mail_note(tmp_path: Path):
    import json as _json
    from fastapi.testclient import TestClient
    from aiapp_core.testing import mail_source

    fake = FakeHorizon()
    settings = _settings(tmp_path, inbox_token="secret")
    app = create_app(spec(), settings, sender=fake, start_worker=False)
    pdf = make_pdf(tmp_path / "x.pdf", title="Invoice 1").read_bytes()
    note = _json.dumps(mail_source(subject="By HTTP"))
    auth = {"Authorization": "Bearer secret"}
    with TestClient(app) as client:
        send = lambda files, note=note, headers=auth: client.post("/inbox", files=files, data={"note": note}, headers=headers)  # noqa: E731
        assert send([("files", ("a.pdf", pdf, "application/pdf"))], headers={}).status_code == 401
        assert send([("files", ("a.pdf", pdf, "application/pdf"))] * 2).status_code == 400  # wrong count
        assert send([("files", ("a.pdf", b"hello", "application/pdf"))]).status_code == 400  # not a PDF
        assert send([("files", ("a.pdf", pdf, "application/pdf"))], note="{}").status_code == 400  # no mail_id
        r = send([("files", ("../../etc/a b.pdf", pdf, "application/pdf"))])
        assert r.status_code == 200 and r.json()["placed"] == ["a_b.pdf"]  # the name is cleaned
    for p in settings.inbox_dir.iterdir():
        settle(p)
    app.state.worker.run_once(wait=True)
    job = app.state.db.list_jobs()[0]
    assert job.title == "a_b.pdf" and job.source["subject"] == "By HTTP"


def test_post_inbox_is_off_without_a_token(tmp_path: Path):
    from fastapi.testclient import TestClient

    app = create_app(spec(), _settings(tmp_path), sender=FakeHorizon(), start_worker=False)
    with TestClient(app) as client:
        r = client.post("/inbox", files=[("files", ("a.pdf", b"%PDF", "application/pdf"))], data={"note": "{}"})
        assert r.status_code == 404

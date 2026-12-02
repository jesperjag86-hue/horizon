"""Demo mode: sample PDFs, dummy reader, demo controls - through the normal flow."""

from __future__ import annotations

import random
from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import BaseModel

from aiapp_core import AppSpec, DemoSample, DisplayRow, create_app
from aiapp_core.config import User
from aiapp_core.testing import FakeHorizon, make_settings
from aiapp_core.worker import DemoFeeder

TOKEN = "demo-token"


class Data(BaseModel):
    title: str


SAMPLES = tuple(DemoSample(((f"file_{i}.pdf", f"Sample title {i}"),)) for i in range(5))

SPEC = AppSpec(
    name="TEST",
    tagline="Test app",
    color="#000",
    files_per_job=1,
    file_roles=(),
    task_description=lambda files: "Read it",
    output_model=Data,
    system_prompt="",
    user_prompt="",
    dummy_read=lambda titles: Data(title=titles[0]),
    summarize=lambda d: f"Read: {d.title}.",
    display=lambda d: [DisplayRow("Title", d.title)],
    store_target="test_target",
    store_label="Store it",
    stored_text="Stored.",
    demo_samples=SAMPLES,
    demo_start=("ready", "completed", "running"),
)


def demo_app(tmp_path: Path, **overrides):
    users = {
        "anna@horizon.demo": User("anna@horizon.demo", "Anna Jensen", "demo"),
        "peter@horizon.demo": User("peter@horizon.demo", "Peter Holm", "demo"),
    }
    settings = make_settings(
        tmp_path, demo_mode=True, demo_control_token=TOKEN, demo_read_seconds=(0.0, 0.0), users=users, **overrides
    )
    fake = FakeHorizon()
    app = create_app(SPEC, settings, sender=fake, start_worker=False)
    return app, fake


def test_demo_mode_always_uses_the_dummy_reader(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    app, _ = demo_app(tmp_path, reader="claude")
    assert app.state.reader.name == "dummy"


def test_feeder_adds_samples_through_the_inbox_without_duplicates(tmp_path: Path):
    app, fake = demo_app(tmp_path, demo_max_open=3)
    worker = app.state.worker
    feeder = DemoFeeder(worker, rand=random.Random(1))
    titles = [feeder.feed() for _ in range(4)]
    assert titles[3] is None  # at most 3 open tasks
    assert len(set(titles[:3])) == 3  # never the same file twice
    worker.run_once(wait=True)

    jobs = app.state.db.list_jobs()
    assert sorted(j.title for j in jobs) == sorted(titles[:3])
    assert all(j.status == "READY" and j.reader == "dummy" for j in jobs)
    # The dummy reader read the PDF title (not the file name).
    assert {j.result for j in jobs} == {f"Read: Sample title {t[5]}." for t in titles[:3]}
    assert [c[0] for c in fake.calls].count("POST") == 3


def test_paused_app_neither_feeds_nor_reads(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    worker = app.state.worker
    worker.paused = True
    worker.demo.next_at = 0  # a new sample would be due
    worker.run_once(wait=True)
    assert app.state.db.list_jobs() == []


def test_demo_controls_need_the_token_and_demo_mode(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    with TestClient(app) as client:
        assert client.post("/demo/pause").status_code == 403
        assert client.post("/demo/pause", headers={"x-demo-token": "wrong"}).status_code == 403
        r = client.post("/demo/pause", headers={"x-demo-token": TOKEN})
        assert r.status_code == 200 and r.json()["paused"] is True
        assert client.post("/demo/resume", headers={"x-demo-token": TOKEN}).json()["paused"] is False
        started = client.post("/demo/new-task", headers={"x-demo-token": TOKEN}).json()["started"]
        assert started.startswith("file_")

    normal = create_app(SPEC, make_settings(tmp_path / "n", demo_control_token=TOKEN), sender=FakeHorizon(), start_worker=False)
    with TestClient(normal) as client:
        assert client.post("/demo/reset", headers={"x-demo-token": TOKEN}).status_code == 404


def test_reset_starts_the_demo_board_through_horizon(tmp_path: Path):
    app, fake = demo_app(tmp_path)
    with TestClient(app) as client:
        client.post("/demo/new-task", headers={"x-demo-token": TOKEN})
        app.state.worker.run_once(wait=True)
        r = client.post("/demo/reset", headers={"x-demo-token": TOKEN}).json()
    assert r["started"] == [
        "file_0.pdf (ready)", "file_1.pdf (completed)", "file_2.pdf (running)",
    ]
    jobs = {j.title: j for j in app.state.db.list_jobs()}
    assert set(jobs) == {"file_0.pdf", "file_1.pdf", "file_2.pdf"}  # the earlier task is gone
    assert jobs["file_0.pdf"].status == "READY"
    assert jobs["file_1.pdf"].status == "STORED" and jobs["file_1.pdf"].stored_by_name == "Peter Holm"
    assert jobs["file_2.pdf"].status == "RUNNING"

    fake.calls.clear()
    app.state.horizon.flush()
    bodies = [c[2] for c in fake.calls]
    assert {"status": "DONE", "completedBy": "peter@horizon.demo"} in bodies
    assert sum(1 for b in bodies if b.get("status") == "RUNNING") == 3


def test_one_click_login_only_in_demo_mode(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    with TestClient(app) as client:
        assert "Log in as Anna Jensen" in client.get("/login").text
        r = client.post("/login/demo", data={"email": "peter@horizon.demo"}, follow_redirects=False)
        assert r.status_code == 303
        assert "Peter Holm" in client.get("/").text

    normal = create_app(SPEC, make_settings(tmp_path / "n"), sender=FakeHorizon(), start_worker=False)
    with TestClient(normal) as client:
        assert "Log in as" not in client.get("/login").text
        assert client.post("/login/demo", data={"email": "anna@horizon.demo"}).status_code == 404


def test_link_from_horizon_opens_the_task_without_a_login_in_demo_mode(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    app.state.worker.demo.feed()
    app.state.worker.run_once(wait=True)
    ext = app.state.db.list_jobs()[0].external_id
    with TestClient(app) as client:
        r = client.get(f"/results/{ext}?demo_user=peter@horizon.demo", follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == f"/results/{ext}"
        page = client.get(f"/results/{ext}")
        assert "Store it" in page.text and "Peter Holm" in page.text
        # An unknown user still gets the login page.
        client.post("/logout")
        r = client.get(f"/results/{ext}?demo_user=someone@else.com", follow_redirects=False)
        assert r.headers["location"].startswith("/login")


def test_demo_user_links_are_ignored_outside_demo_mode(tmp_path: Path):
    app = create_app(SPEC, make_settings(tmp_path), sender=FakeHorizon(), start_worker=False)
    with TestClient(app) as client:
        r = client.get("/results/x?demo_user=anna@horizon.demo", follow_redirects=False)
        assert r.headers["location"] == "/login?next=/results/x"


def test_a_call_from_horizon_makes_waiting_updates_go_out_at_once(tmp_path: Path):
    from aiapp_core.horizon import HttpResponse

    app, fake = demo_app(tmp_path)
    app.state.horizon.task_started("e1", "a.pdf", "Read")
    fake.responses = [ConnectionError("Horizon is down")]
    app.state.horizon.flush()
    assert app.state.db.pending_outbox()[0]["next_attempt_at"] is not None  # waiting to retry

    with TestClient(app) as client:
        client.get("/demo/status", headers={"x-demo-token": TOKEN})  # Horizon is back
    app.state.horizon.flush()
    assert app.state.db.outbox_counts() == {"sent": 1}


def test_new_task_seconds_zero_turns_off_self_feeding(tmp_path: Path):
    app, _ = demo_app(tmp_path, demo_new_task_seconds=0)
    worker = app.state.worker
    worker.demo.next_at = 0  # would be due
    worker.run_once(wait=True)
    assert app.state.db.list_jobs() == []
    # "New task now" from Horizon still works.
    assert worker.demo.feed() is not None

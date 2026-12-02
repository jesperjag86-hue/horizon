"""Demo mode: dummy reader with reading time, one-click login, Horizon's demo controls."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
from pydantic import BaseModel

from aiapp_core import AppSpec, DisplayRow, create_app
from aiapp_core.config import User
from aiapp_core.testing import FakeHorizon, deliver_by_mail, make_settings

TOKEN = "demo-token"


class Data(BaseModel):
    title: str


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


def a_mail(app, name: str = "file_1.pdf", text: str = "Sample title 1"):
    deliver_by_mail(app.state.settings.inbox_dir, [(name, text)])
    app.state.worker.run_once(wait=True)
    return app.state.db.list_jobs()[0]


def test_demo_mode_always_uses_the_dummy_reader(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test")
    app, _ = demo_app(tmp_path, reader="claude")
    assert app.state.reader.name == "dummy"


def test_the_apps_never_create_their_own_pdfs(tmp_path: Path):
    """Every PDF comes through the mailbox: with nothing delivered, nothing happens."""
    app, fake = demo_app(tmp_path)
    for _ in range(3):
        app.state.worker.run_once(wait=True)
    assert app.state.db.list_jobs() == [] and fake.calls == []
    with TestClient(app) as client:
        assert client.post("/demo/new-task", headers={"x-demo-token": TOKEN}).status_code in (404, 405)


def test_paused_app_does_not_read(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    app.state.worker.paused = True
    deliver_by_mail(app.state.settings.inbox_dir, [("a.pdf", "x")])
    app.state.worker.run_once(wait=True)
    assert [j.status for j in app.state.db.list_jobs()] == ["RUNNING"]


def test_demo_controls_need_the_token_and_demo_mode(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    with TestClient(app) as client:
        assert client.post("/demo/pause").status_code == 403
        assert client.post("/demo/pause", headers={"x-demo-token": "wrong"}).status_code == 403
        r = client.post("/demo/pause", headers={"x-demo-token": TOKEN})
        assert r.status_code == 200 and r.json()["paused"] is True
        assert client.post("/demo/resume", headers={"x-demo-token": TOKEN}).json()["paused"] is False

    normal = create_app(SPEC, make_settings(tmp_path / "n", demo_control_token=TOKEN), sender=FakeHorizon(), start_worker=False)
    with TestClient(normal) as client:
        assert client.post("/demo/reset", headers={"x-demo-token": TOKEN}).status_code == 404


def test_reset_forgets_everything(tmp_path: Path):
    app, _ = demo_app(tmp_path)
    a_mail(app)
    with TestClient(app) as client:
        r = client.post("/demo/reset", headers={"x-demo-token": TOKEN}).json()
    assert r["started"] == [] and app.state.db.list_jobs() == []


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
    ext = a_mail(app).external_id
    with TestClient(app) as client:
        r = client.get(f"/results/{ext}?demo_user=peter@horizon.demo", follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == f"/results/{ext}"
        page = client.get(f"/results/{ext}")
        assert "Store it" in page.text and "Peter Holm" in page.text
        client.post("/logout")
        r = client.get(f"/results/{ext}?demo_user=someone@else.com", follow_redirects=False)
        assert r.headers["location"].startswith("/login")


def test_demo_user_links_are_ignored_outside_demo_mode(tmp_path: Path):
    app = create_app(SPEC, make_settings(tmp_path), sender=FakeHorizon(), start_worker=False)
    with TestClient(app) as client:
        r = client.get("/results/x?demo_user=anna@horizon.demo", follow_redirects=False)
        assert r.headers["location"] == "/login?next=/results/x"


def test_a_call_from_horizon_makes_waiting_updates_go_out_at_once(tmp_path: Path):
    app, fake = demo_app(tmp_path)
    app.state.horizon.task_started("e1", "a.pdf", "Read")
    fake.responses = [ConnectionError("Horizon is down")]
    app.state.horizon.flush()
    assert app.state.db.pending_outbox()[0]["next_attempt_at"] is not None  # waiting to retry

    with TestClient(app) as client:
        client.get("/demo/status", headers={"x-demo-token": TOKEN})  # Horizon is back
    app.state.horizon.flush()
    assert app.state.db.outbox_counts() == {"sent": 1}

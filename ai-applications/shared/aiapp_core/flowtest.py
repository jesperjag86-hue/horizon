"""The end-to-end flow every app must pass (used by each app's tests)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from . import create_app
from .spec import AppSpec
from .testing import FakeHorizon, deliver_by_mail, mail_source, make_settings


def run_flow(spec: AppSpec[Any], tmp_path: Path, file_names: list[str], titles: list[str]) -> dict[str, Any]:
    """Drops the PDF(s) in the inbox, lets the app read them with the dummy reader
    (which reads the PDF titles), stores the result as Anna, and returns what was sent to Horizon."""
    fake = FakeHorizon()
    settings = make_settings(tmp_path)
    app = create_app(spec, settings, sender=fake, start_worker=False)

    # Delivered the way the mail handler does it: with its note (every PDF comes through the mailbox).
    deliver_by_mail(settings.inbox_dir, list(zip(file_names, titles)), mail_source(subject="Test mail"))
    app.state.worker.run_once(wait=True)

    jobs = app.state.db.list_jobs()
    assert len(jobs) == 1
    job = jobs[0]
    assert job.status == "READY" and job.reader == "dummy" and job.error is None

    # Staging (the PDF has arrived), Running (reading), Ready (the result)
    post, running, ready = fake.calls[0], fake.calls[1], fake.calls[2]
    assert post[0] == "POST" and post[1] == "http://horizon.test/api/v1/tasks"
    assert post[2]["status"] == "STAGED" and post[2]["externalId"] == job.external_id
    assert post[2]["mailTask"] == "mail-m1"  # takes over the mail's card in Horizon
    assert running[0] == "PATCH" and running[2] == {"status": "RUNNING"}
    assert ready[0] == "PATCH" and ready[2]["status"] == "READY"
    assert ready[2]["resultUrl"] == f"http://ai.test/results/{job.external_id}"
    assert ready[2]["result"] == job.result
    assert 'Received by mail from Nordlys Office Supplies <billing@nordlys.test>: "Test mail".' in post[2]["description"]
    assert job.source["subject"] == "Test mail"

    with TestClient(app) as client:
        client.post("/login", data={"email": "anna@horizon.demo", "password": "demo"})
        page = client.get(f"/results/{job.external_id}").text
        assert spec.store_label in page and job.title in page
        assert "Received by mail from" in page and "http://mail.test/mails/m1" in page
        kind = "text/plain; charset=utf-8" if file_names[0].endswith(".txt") else "application/pdf"
        assert client.get(f"/results/{job.external_id}/files/0").headers["content-type"] == kind
        client.post(f"/results/{job.external_id}/store")
        assert spec.stored_text in client.get(f"/results/{job.external_id}").text

    app.state.horizon.flush()
    done = fake.calls[-1]
    assert done[2] == {"status": "DONE", "completedBy": "anna@horizon.demo"}
    stored = app.state.db.stored_results(job.external_id)
    assert len(stored) == 1 and stored[0]["target"] == spec.store_target
    return {"post": post[2], "ready": ready[2], "job": job}

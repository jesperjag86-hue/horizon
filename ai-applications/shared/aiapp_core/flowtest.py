"""The end-to-end flow every app must pass (used by each app's tests)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from . import create_app
from .spec import AppSpec
from .testing import FakeHorizon, make_pdf, make_settings


def run_flow(spec: AppSpec[Any], tmp_path: Path, file_names: list[str], titles: list[str]) -> dict[str, Any]:
    """Drops the PDF(s) in the inbox, lets the app read them with the dummy reader
    (which reads the PDF titles), stores the result as Anna, and returns what was sent to Horizon."""
    fake = FakeHorizon()
    settings = make_settings(tmp_path)
    app = create_app(spec, settings, sender=fake, start_worker=False)

    folder = settings.inbox_dir if spec.files_per_job == 1 else settings.inbox_dir / "comparison-1"
    for name, title in zip(file_names, titles):
        make_pdf(folder / name, text=title)
    app.state.worker.run_once(wait=True)

    jobs = app.state.db.list_jobs()
    assert len(jobs) == 1
    job = jobs[0]
    assert job.status == "READY" and job.reader == "dummy" and job.error is None

    post, ready = fake.calls[0], fake.calls[1]
    assert post[0] == "POST" and post[1] == "http://horizon.test/api/v1/tasks"
    assert post[2]["status"] == "RUNNING" and post[2]["externalId"] == job.external_id
    assert ready[0] == "PATCH" and ready[2]["status"] == "READY"
    assert ready[2]["resultUrl"] == f"http://ai.test/results/{job.external_id}"
    assert ready[2]["result"] == job.result

    with TestClient(app) as client:
        client.post("/login", data={"email": "anna@horizon.demo", "password": "demo"})
        page = client.get(f"/results/{job.external_id}").text
        assert spec.store_label in page and job.title in page
        assert client.get(f"/results/{job.external_id}/files/0").headers["content-type"] == "application/pdf"
        client.post(f"/results/{job.external_id}/store")
        assert spec.stored_text in client.get(f"/results/{job.external_id}").text

    app.state.horizon.flush()
    done = fake.calls[-1]
    assert done[2] == {"status": "DONE", "completedBy": "anna@horizon.demo"}
    stored = app.state.db.stored_results(job.external_id)
    assert len(stored) == 1 and stored[0]["target"] == spec.store_target
    return {"post": post[2], "ready": ready[2], "job": job}

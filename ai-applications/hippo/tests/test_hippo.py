from pathlib import Path

from aiapp_core.flowtest import run_flow
from hippo.spec import SPEC, PolicyFeatures, summarize


def policy(**kw) -> PolicyFeatures:
    base = dict(policyholder="Hansen Byg A/S", policy_number="P-1", line_of_business="commercial property",
                period_start="2026-01-01", period_end="2026-12-31", currency="DKK", sum_insured=25_000_000.0,
                deductible=10_000.0, premium=184_000.0, coverage_lines=["Fire", "Storm"], exclusions=["War"], issues=[])
    return PolicyFeatures(**{**base, **kw})


def test_summary_of_a_clear_policy():
    assert summarize(policy()) == (
        "Hansen Byg A/S: sum insured DKK 25,000,000, deductible DKK 10,000, 2 coverage lines and 1 exclusions "
        "extracted. Ready to store in the administrative tool."
    )


def test_summary_when_an_underwriter_must_check():
    assert summarize(policy(issues=["2 exclusions do not match a known clause"])).endswith(
        "2 exclusions do not match a known clause. Needs an underwriter's check."
    )


def test_full_flow(tmp_path: Path):
    sent = run_flow(SPEC, tmp_path, ["hansen_byg_property_policy_2026.pdf"], ["Hansen Byg A/S - Commercial property policy 2026"])
    assert sent["ready"]["result"].startswith("Hansen Byg: sum insured DKK ")
    assert sent["post"]["description"].startswith("Extract the key features and store them in the administrative tool. Received by mail from")


def test_hiro_looks_up_a_policy_by_its_number(tmp_path: Path):
    from fastapi.testclient import TestClient

    from aiapp_core.testing import FakeHorizon, make_settings
    from aiapp_core.web import create_app

    app = create_app(SPEC, make_settings(tmp_path, inbox_token="tok", demo_mode=True, demo_control_token="d"),
                     sender=FakeHorizon(), start_worker=False)
    with TestClient(app) as client:
        assert client.get("/api/records", params={"value": "CYB-55871-07"}).status_code == 401
        found = client.get("/api/records", params={"value": "CYB-55871-07"},
                           headers={"Authorization": "Bearer tok"}).json()
        assert found["field"] == "policy_number"
        assert [(r["premium"], r["source"]) for r in found["records"]] == [(2150.0, "demo register")]
        none = client.get("/api/records", params={"value": "AVB-339201"}, headers={"Authorization": "Bearer tok"})
        assert none.json()["records"] == []

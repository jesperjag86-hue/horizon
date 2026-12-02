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

from pathlib import Path

from aiapp_core.flowtest import run_flow
from horse.spec import SPEC, PolicyChange, PolicyComparison, summarize


def comparison(changes, unclear=()) -> PolicyComparison:
    return PolicyComparison(policyholder="Hansen Byg A/S", old_policy="2025", new_policy="2026",
                            changes=changes, unclear=list(unclear))


def test_no_changes():
    assert summarize(comparison([])) == "No changes found."


def test_changes_most_important_first():
    s = summarize(comparison([
        PolicyChange(area="deductible", old="DKK 10,000", new="DKK 25,000", importance="medium"),
        PolicyChange(area="flood exclusion", old=None, new="added", importance="high"),
    ]))
    assert s == "2 changes found: new flood exclusion, deductible DKK 10,000 → DKK 25,000."


def test_unclear_changes_need_a_check():
    s = summarize(comparison([PolicyChange(area="limit", old="5m", new="10m", importance="high")], ["New clause 7"]))
    assert s == "1 change found: limit 5m → 10m. Needs an underwriter's check."


def test_full_flow_with_old_and_new_file(tmp_path: Path):
    sent = run_flow(
        SPEC, tmp_path,
        ["hansen_byg_property_2026.pdf", "hansen_byg_property_2025.pdf"],
        ["Hansen Byg property policy 2026", "Hansen Byg property policy 2025"],
    )
    # The old policy (2025) comes first, whatever order the files were dropped in.
    assert sent["post"]["title"] == "hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf"

"""HORSE compares two versions of an insurance policy and reports the differences.
The employee checks the comparison and stores it on the policy."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from aiapp_core import AppSpec, DemoSample, DisplayRow
from aiapp_core.fmt import seed, text, words_from_name


class PolicyChange(BaseModel):
    area: str = Field(description="What changed, e.g. deductible, premium, flood exclusion")
    old: str | None = Field(description="Value or wording in the old policy; null if it was added")
    new: str | None = Field(description="Value or wording in the new policy; null if it was removed")
    importance: Literal["high", "medium", "low"] = Field(
        description="high: changes cover, limits or exclusions; medium: price or deductible; low: wording only"
    )


class PolicyComparison(BaseModel):
    policyholder: str | None
    old_policy: str | None = Field(description="Short label for the old policy, e.g. its period")
    new_policy: str | None = Field(description="Short label for the new policy")
    changes: list[PolicyChange] = Field(description="Every material difference, most important first")
    unclear: list[str] = Field(
        description="Differences an underwriter must check, e.g. a clause with no match in the other "
        "policy or wording whose effect is unclear. Empty if there is nothing."
    )


SYSTEM_PROMPT = """You are an underwriting assistant. You compare an old and a new version of an insurance policy and report what has changed.

The first PDF is the old policy and the second is the new one. Report every material difference: cover, limits, sums insured, deductibles, premium, exclusions, conditions and period. Skip pure formatting or layout changes. Keep `old` and `new` short. Order the changes by importance, most important first. If nothing material changed, return an empty `changes` list.

In `unclear`, list differences an underwriter must check: a clause in one policy with no match in the other, or new wording whose effect on cover is unclear."""

USER_PROMPT = "Compare the old and the new policy."

_ORDER = {"high": 0, "medium": 1, "low": 2}


def _describe(c: PolicyChange) -> str:
    if c.old and c.new:
        return f"{c.area} {c.old} → {c.new}"
    if c.new:
        return f"new {c.area}" if c.new.lower() in ("added", "yes") else f"{c.area} added ({c.new})"
    if c.old:
        return f"{c.area} removed"
    return c.area


def summarize(d: PolicyComparison) -> str:
    if not d.changes:
        base = "No changes found."
    else:
        changes = sorted(d.changes, key=lambda c: _ORDER[c.importance])
        shown = ", ".join(_describe(c) for c in changes[:3]) + (", …" if len(changes) > 3 else "")
        n = len(changes)
        base = f"{n} change{'s' if n != 1 else ''} found: {shown}."
    return f"{base} Needs an underwriter's check." if d.unclear else base


def display(d: PolicyComparison) -> list[DisplayRow]:
    rows = [
        DisplayRow("Policyholder", text(d.policyholder)),
        DisplayRow("Old policy", text(d.old_policy)),
        DisplayRow("New policy", text(d.new_policy)),
    ]
    for c in sorted(d.changes, key=lambda c: _ORDER[c.importance]):
        rows.append(DisplayRow(f"{c.area} ({c.importance})", f"{text(c.old)} → {text(c.new)}"))
    if not d.changes:
        rows.append(DisplayRow("Changes", "No changes found"))
    rows.append(DisplayRow("To check", text(d.unclear)))
    return rows


def dummy_read(titles: list[str]) -> PolicyComparison:
    """Dummy comparison made up from the titles of the old and the new PDF."""
    n = seed(titles)
    pool = [
        PolicyChange(area="flood exclusion", old=None, new="added", importance="high"),
        PolicyChange(area="deductible", old="DKK 10,000", new="DKK 25,000", importance="medium"),
        PolicyChange(area="premium", old="DKK 184,000", new="DKK 198,700", importance="medium"),
        PolicyChange(area="limit", old="DKK 5m", new="DKK 10m", importance="high"),
        PolicyChange(area="vehicles", old="14", new="13", importance="medium"),
    ]
    k = n % 4  # 0-3 changes
    return PolicyComparison(
        policyholder=words_from_name(titles[0], drop=("old", "new", "policy", "property", "commercial", "liability", "cargo", "fleet", "insurance")),
        old_policy=titles[0],
        new_policy=titles[-1],
        changes=[pool[(n + i) % len(pool)] for i in range(k)],
        unclear=["A new clause has no match in the old policy"] if n % 5 == 0 else [],
    )


SPEC = AppSpec(
    name="HORSE",
    tagline="Compares old and new policies",
    color="#0f766e",
    files_per_job=2,
    file_roles=("old policy", "new policy"),
    task_description=lambda files: f"Compare the old policy ({files[0]}) with the new one ({files[1]}).",
    output_model=PolicyComparison,
    system_prompt=SYSTEM_PROMPT,
    user_prompt=USER_PROMPT,
    dummy_read=dummy_read,
    summarize=summarize,
    display=display,
    store_target="policy",
    store_label="Store the comparison on the policy",
    stored_text="The comparison is stored on the policy.",
    demo_samples=(
        DemoSample((("hansen_byg_property_2025.pdf", "Hansen Byg A/S - Commercial property policy 2025"), ("hansen_byg_property_2026.pdf", "Hansen Byg A/S - Commercial property policy 2026"))),
        DemoSample((("ostergaard_fleet_2025.pdf", "Østergaard Holding - Motor fleet policy 2025"), ("ostergaard_fleet_2026.pdf", "Østergaard Holding - Motor fleet policy 2026"))),
        DemoSample((("nordic_freight_cargo_2025.pdf", "Nordic Freight - Cargo policy 2025"), ("nordic_freight_cargo_2026.pdf", "Nordic Freight - Cargo policy 2026"))),
        DemoSample((("skov_co_liability_2025.pdf", "Skov & Co - Liability policy 2025"), ("skov_co_liability_2026.pdf", "Skov & Co - Liability policy 2026"))),
    ),
    demo_start=("ready", "running"),
)

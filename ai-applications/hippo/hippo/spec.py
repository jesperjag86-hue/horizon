"""HIPPO reads insurance policies (underwriting lines) and extracts the most important features.
The employee checks them and stores them in the administrative tool."""

from __future__ import annotations

from pydantic import BaseModel, Field

from aiapp_core import AppSpec, DemoSample, DisplayRow
from aiapp_core.fmt import money, needs_check, seed, text, words_from_name


class PolicyFeatures(BaseModel):
    policyholder: str
    policy_number: str | None
    line_of_business: str | None = Field(description="e.g. commercial property, liability, motor fleet, cargo")
    period_start: str | None = Field(description="YYYY-MM-DD")
    period_end: str | None = Field(description="YYYY-MM-DD")
    currency: str | None = Field(description="ISO code, e.g. DKK")
    sum_insured: float | None = Field(description="Total sum insured or limit of liability")
    deductible: float | None = Field(description="Deductible per claim")
    premium: float | None = Field(description="Annual premium")
    coverage_lines: list[str] = Field(description="Each covered risk or coverage line, briefly")
    exclusions: list[str] = Field(description="Each exclusion, briefly")
    issues: list[str] = Field(
        description="Anything an underwriter must check before storing, e.g. clauses that do not match "
        "a known standard clause, missing limits, or unreadable parts. Empty if there is nothing."
    )


SYSTEM_PROMPT = """You are an underwriting assistant. You read insurance policy documents and extract the most important features, so they can be stored in the insurer's administrative tool.

Use null for anything the policy does not state; never guess. Write dates as YYYY-MM-DD and amounts as plain numbers without currency symbols or thousands separators. Keep each coverage line and exclusion short, a few words each, in the policy's own terms.

In `issues`, list anything an underwriter must check before the features are stored: a clause that does not match a standard clause, a missing or contradictory limit or deductible, or parts of the document you could not read. Leave `issues` empty when the policy is complete and clear."""

USER_PROMPT = "Extract the key features of this insurance policy."


def summarize(d: PolicyFeatures) -> str:
    parts = []
    if d.sum_insured is not None:
        parts.append(f"sum insured {money(d.currency, d.sum_insured)}")
    if d.deductible is not None:
        parts.append(f"deductible {money(d.currency, d.deductible)}")
    parts.append(f"{len(d.coverage_lines)} coverage lines and {len(d.exclusions)} exclusions extracted")
    base = f"{d.policyholder}: {', '.join(parts)}."
    if d.issues:
        return needs_check(base, d.issues, "Needs an underwriter's check.")
    return f"{base} Ready to store in the administrative tool."


def display(d: PolicyFeatures) -> list[DisplayRow]:
    period = f"{text(d.period_start)} to {text(d.period_end)}" if d.period_start or d.period_end else "—"
    return [
        DisplayRow("Policyholder", text(d.policyholder)),
        DisplayRow("Policy number", text(d.policy_number)),
        DisplayRow("Line of business", text(d.line_of_business)),
        DisplayRow("Period", period),
        DisplayRow("Sum insured", money(d.currency, d.sum_insured)),
        DisplayRow("Deductible", money(d.currency, d.deductible)),
        DisplayRow("Premium", money(d.currency, d.premium)),
        DisplayRow("Coverage lines", text(d.coverage_lines)),
        DisplayRow("Exclusions", text(d.exclusions)),
        DisplayRow("To check", text(d.issues)),
    ]


def dummy_read(titles: list[str]) -> PolicyFeatures:
    """Dummy result made up from the PDF title, e.g. 'Hansen Byg A/S - Commercial property policy 2026'."""
    title = titles[0]
    n = seed(titles)
    coverages = ["Fire", "Storm", "Water damage", "Theft", "Business interruption", "Glass", "Electrical", "Flood"]
    k = 3 + n % 5
    unclear = n % 4 == 0
    return PolicyFeatures(
        policyholder=words_from_name(title, drop=("policy", "property", "commercial", "liability", "cargo", "fleet", "motor", "insurance")),
        policy_number=f"P-{n % 900000 + 100000}",
        line_of_business="commercial property",
        period_start="2026-01-01",
        period_end="2026-12-31",
        currency="DKK",
        sum_insured=float((n % 50 + 5) * 1_000_000),
        deductible=float((n % 4 + 1) * 5_000),
        premium=float((n % 200 + 20) * 1_000),
        coverage_lines=coverages[:k],
        exclusions=["War and terrorism", "Wear and tear"],
        issues=["1 exclusion does not match a known clause"] if unclear else [],
    )


SPEC = AppSpec(
    name="HIPPO",
    tagline="UW line reader for insurance policies",
    color="#7c3aed",
    files_per_job=1,
    file_roles=(),
    task_description=lambda files: "Extract the key features and store them in the administrative tool.",
    output_model=PolicyFeatures,
    system_prompt=SYSTEM_PROMPT,
    user_prompt=USER_PROMPT,
    dummy_read=dummy_read,
    summarize=summarize,
    display=display,
    store_target="administrative_tool",
    store_label="Store in the administrative tool",
    stored_text="The key features are stored in the administrative tool.",
    demo_samples=(
        DemoSample((("hansen_byg_property_policy_2026.pdf", "Hansen Byg A/S - Commercial property policy 2026"),)),
        DemoSample((("skov_co_liability_policy.pdf", "Skov & Co - Liability policy 2026"),)),
        DemoSample((("nordic_freight_cargo_policy.pdf", "Nordic Freight - Cargo policy 2026"),)),
        DemoSample((("ostergaard_fleet_policy_2026.pdf", "Østergaard Holding - Motor fleet policy 2026"),)),
    ),
    demo_start=("ready", "completed"),
)

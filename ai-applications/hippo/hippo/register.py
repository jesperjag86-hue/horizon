"""The policies HIPPO has stored, in demo mode: a stand-in for the administrative tool.

In production HIPPO's stored results are the policies (every policy HIPPO read and an
employee stored). In demo mode these are added, so HIRO can check the lines of its sample
premium invoices against the policy (GET /api/records?value=<policy number>). They match
the invoices, except:
  - Aviva's cyber policy CYB-55871-07 is stored with a premium of GBP 2,150; the invoice
    bills 2,450 (HIRO: the premium differs from the policy),
  - Länsförsäkringar's business interruption policy AVB-339201 is not stored at all
    (HIRO: not in HIPPO).
"""

from __future__ import annotations

from typing import Any

YEAR = ("2027-01-01", "2027-12-31")

# (policyholder, currency, [(policy number, line of business, premium, sum insured)])
_POLICIES = [
    ("Vesterhavets Byggeselskab A/S", "DKK", [
        ("40-118-0233", "commercial property: building", 38450.0, 42_000_000.0),
        ("40-118-0234", "commercial property: contents", 12980.0, 9_500_000.0),
        ("51-220-7781", "motor: van", 9640.0, None),
        ("51-220-7782", "motor: van", 10215.0, None),
        ("51-220-7783", "motor: car", 6380.0, None),
        ("62-004-1129", "liability", 21700.0, 10_000_000.0),
        ("70-310-0045", "workers' compensation", 31920.0, None),
    ]),
    ("Lindqvist Logistik AB", "SEK", [
        ("FAS-339201", "commercial property: building", 64300.0, 85_000_000.0),
        ("FOR-118450", "motor: truck", 28750.0, None),
        ("FOR-118451", "motor: truck", 27980.0, None),
        ("FOR-118452", "motor: car", 8420.0, None),
        ("TRA-002214", "cargo", 19600.0, 2_000_000.0),
        ("ANS-774410", "liability", 14250.0, 20_000_000.0),
    ]),
    ("Ashcombe Hotels Ltd", "GBP", [
        ("PRP-55871-01", "commercial property: building", 18400.0, 14_500_000.0),
        ("PRP-55871-02", "commercial property: building", 9850.0, 6_200_000.0),
        ("PRP-55871-03", "commercial property: contents", 6120.0, 1_800_000.0),
        ("BIN-55871-04", "business interruption", 7300.0, 4_000_000.0),
        ("LIA-55871-05", "liability", 5980.0, 10_000_000.0),
        ("MOT-55871-06", "motor fleet", 8640.0, None),
        ("CYB-55871-07", "cyber", 2150.0, 1_000_000.0),  # the invoice says 2,450
    ]),
]


def demo_policies() -> list[dict[str, Any]]:
    """The stored policies in demo mode, in the shape of HIPPO's PolicyFeatures."""
    return [
        {"policyholder": holder, "policy_number": number, "line_of_business": line, "period_start": YEAR[0],
         "period_end": YEAR[1], "currency": currency, "sum_insured": sum_insured, "deductible": None,
         "premium": premium, "coverage_lines": [], "exclusions": [], "issues": []}
        for holder, currency, policies in _POLICIES
        for number, line, premium, sum_insured in policies
    ]

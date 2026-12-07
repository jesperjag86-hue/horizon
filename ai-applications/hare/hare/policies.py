"""The customers' policies HARE answers from.

A stand-in for the insurer's policy system: in production HARE would look the
policy up there (or use the features HIPPO extracted and stored). Each clause
has a number, so answers can cite it.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Clause:
    number: str  # "§4.2"
    title: str
    topic: str  # water | bicycle | storm | travel | accident | theft | fire
    covered: str  # yes | partly | no
    text: str


@dataclass(frozen=True)
class Policy:
    holder: str
    email: str
    number: str
    product: str
    currency: str
    deductible: float
    clauses: tuple[Clause, ...]

    def as_text(self) -> str:
        lines = [
            f"Policy {self.number}: {self.product}",
            f"Policyholder: {self.holder} <{self.email}>",
            f"Deductible per claim: {self.currency} {self.deductible:,.0f}",
            "Clauses:",
        ]
        lines += [f"{c.number} {c.title}: {c.text}" for c in self.clauses]
        return "\n".join(lines)


_HOME = (
    Clause("§2.1", "Fire", "fire", "yes", "Fire, lightning and explosion damage to contents is covered."),
    Clause("§3.1", "Theft from the home", "theft", "yes", "Theft after break-in to the home is covered."),
    Clause("§3.4", "Bicycle theft", "bicycle", "partly",
           "Theft of a bicycle is covered up to DKK 10,000 if it was locked with an approved lock."),
    Clause("§4.2", "Water damage", "water", "yes",
           "Sudden leaks from water installations and household appliances (e.g. a washing machine) are covered."),
    Clause("§4.5", "Groundwater and rising damp", "water", "no", "Damage from groundwater or rising damp is not covered."),
)
_ACCIDENT = Clause("§5.1", "Accidental damage", "accident", "yes",
                   "Sudden accidental damage to contents, e.g. a dropped laptop, is covered (add-on).")
_NO_ACCIDENT = Clause("§5.1", "Accidental damage", "accident", "no",
                      "Accidental damage is not covered: the add-on was not chosen.")
_TRAVEL = Clause("§6.2", "Travel cancellation", "travel", "partly",
                 "Cancellation is covered for acute illness of the insured or close family, not for change of plans.")
_HOUSE = (
    Clause("§2.3", "Storm damage", "storm", "yes", "Storm damage to the roof and outer walls is covered (wind of at least 17.2 m/s)."),
    Clause("§7.2", "Wear and tear", "storm", "no", "Damage caused by wear, rot or lack of maintenance is not covered."),
)

POLICIES: dict[str, Policy] = {
    p.email: p
    for p in [
        Policy("Mette Larsen", "mette.larsen@kunde.test", "H-204518", "Home contents insurance with travel add-on", "DKK", 2_500.0,
               _HOME + (_NO_ACCIDENT, _TRAVEL)),
        Policy("Jonas Berg", "jonas.berg@kunde.test", "H-311907", "Home contents insurance with accident add-on", "DKK", 1_500.0,
               _HOME + (_ACCIDENT,)),
        Policy("Sofie Nielsen", "sofie.nielsen@kunde.test", "HH-88124", "House and home insurance", "DKK", 5_000.0,
               _HOME + _HOUSE + (_ACCIDENT,)),
        Policy("Lars Poulsen", "lars.poulsen@kunde.test", "HH-90233", "House insurance", "DKK", 7_500.0,
               _HOUSE + (Clause("§2.1", "Fire", "fire", "yes", "Fire damage to the building is covered."),)),
        Policy("Ida Krogh", "ida.krogh@kunde.test", "H-402771", "Home contents insurance", "DKK", 2_000.0,
               _HOME + (_NO_ACCIDENT,)),
    ]
}


def find_policy(email: str | None) -> Policy | None:
    return POLICIES.get((email or "").strip().lower())

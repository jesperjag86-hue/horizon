"""Fake incoming mail for development: real .eml files with PDF attachments.

The mix matches what a back-office mailbox receives: supplier invoices,
insurance policies, renewals (old + new policy), now and then a mail that is
hard to route, and rarely one from an unknown sender.
"""

from __future__ import annotations

import random
import re
import tempfile
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path

from aiapp_core.pdfgen import write_pdf

SUPPLIERS = [
    ("Fjordtech ApS", "fjordtech.test"),
    ("Nordlys Office Supplies", "nordlys.test"),
    ("Mortensen El", "mortensen-el.test"),
    ("Bakken Transport", "bakken.test"),
]
POLICYHOLDERS = [
    ("Hansen Byg A/S", "commercial property"),
    ("Skov & Co", "liability"),
    ("Nordic Freight", "cargo"),
    ("Østergaard Holding", "motor fleet"),
    ("Lindholm Bageri", "commercial property"),
    ("Vestkyst Logistik", "cargo"),
]
BROKERS = [("Nordic Broker", "broker.test"), ("Dansk Forsikring", "insurer.test")]
# Private customers asking about their coverage (HARE). Karl has no policy with us.
CUSTOMERS = [
    ("Mette Larsen", "mette.larsen@kunde.test"),
    ("Jonas Berg", "jonas.berg@kunde.test"),
    ("Sofie Nielsen", "sofie.nielsen@kunde.test"),
    ("Lars Poulsen", "lars.poulsen@kunde.test"),
    ("Ida Krogh", "ida.krogh@kunde.test"),
    ("Karl Ukendt", "karl.ukendt@kunde.test"),
]
QUESTIONS = [
    ("Am I covered? Water damage from my washing machine",
     "Hi,\n\nMy washing machine leaked last night and the kitchen floor is soaked. Am I covered?\n\nBest regards"),
    ("My bike was stolen - am I covered?",
     "Hello,\n\nMy bicycle was stolen outside the train station today. It was locked. Is that covered by my insurance?"),
    ("Storm damage to the roof",
     "Hi,\n\nThe storm last night tore off part of our roof. Am I covered for the repair?"),
    ("Cancelled trip - is it covered?",
     "Hello,\n\nI have to cancel our trip to Spain because my mother is in hospital. Am I covered?"),
    ("Dropped my laptop",
     "Hi,\n\nI dropped my laptop on the floor and the screen broke. Is this covered?"),
    ("Er jeg dækket? Vandskade",
     "Hej,\n\nVores vaskemaskine er gået i stykker og har lavet vandskade i bryggerset. Er jeg dækket?\n\nVenlig hilsen"),
]

# Kind of mail -> weight (how often it occurs).
MIX = {"invoice": 35, "policy": 20, "renewal": 15, "question": 15, "unclear": 10, "unknown_sender": 5}


@dataclass
class FakeMail:
    kind: str
    subject: str
    path: Path


def slug(text: str) -> str:
    text = text.replace("Ø", "O").replace("ø", "o").replace("Æ", "AE").replace("æ", "ae").replace("Å", "AA").replace("å", "aa")
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def _pdf_bytes(title: str) -> bytes:
    with tempfile.TemporaryDirectory() as d:
        return write_pdf(Path(d) / "x.pdf", text=title, title=title).read_bytes()


def _message(sender: str, to: str, subject: str, body: str, attachments: list[tuple[str, str]]) -> EmailMessage:
    """attachments: (file name, PDF title)."""
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=sender.split("@")[-1].rstrip(">"))
    msg.set_content(body)
    for name, title in attachments:
        msg.add_attachment(_pdf_bytes(title), maintype="application", subtype="pdf", filename=name)
    return msg


def make_mail(kind: str, rand: random.Random) -> EmailMessage:
    if kind == "invoice":
        name, domain = rand.choice(SUPPLIERS)
        credit = name == "Bakken Transport" and rand.random() < 0.5
        count = 2 if rand.random() < 0.2 else 1
        files = []
        for _ in range(count):
            number = f"CN-{rand.randint(100, 999)}" if credit else str(rand.randint(1000, 99999))
            kind_word = "creditnote" if credit else "invoice"
            title = f"{'Credit note' if credit else 'Invoice'} {number} from {name}"
            files.append((f"{slug(name)}_{kind_word}_{number}.pdf", title))
        subject = f"{'Credit note' if credit else 'Invoice'}{'s' if count > 1 else ''} from {name}"
        return _message(f"{name} <billing@{domain}>", "invoices@company.test", subject,
                        "Please find the attached document(s).\n\nKind regards", files)

    if kind == "policy":
        holder, line = rand.choice(POLICYHOLDERS)
        broker, domain = rand.choice(BROKERS)
        year = rand.choice([2026, 2027])
        number = rand.randint(10000, 99999)
        title = f"{holder} - {line.capitalize()} policy {year}"
        files = [(f"{slug(holder)}_{slug(line)}_policy_{number}.pdf", title)]
        return _message(f"{broker} <policies@{domain}>", "policies@company.test", f"New policy: {holder}",
                        "Attached is the policy document.\n\nKind regards", files)

    if kind == "renewal":
        holder, line = rand.choice(POLICYHOLDERS)
        broker, domain = rand.choice(BROKERS)
        number = rand.randint(10000, 99999)
        base = f"{slug(holder)}_{slug(line)}_{number}"
        files = [
            (f"{base}_2025.pdf", f"{holder} - {line.capitalize()} policy 2025"),
            (f"{base}_2026.pdf", f"{holder} - {line.capitalize()} policy 2026"),
        ]
        rand.shuffle(files)  # the handler must not depend on the order
        return _message(f"{broker} <renewals@{domain}>", "policies@company.test",
                        f"Renewal: {holder} {line}, 2025 vs 2026", "Old and new policy attached.\n\nKind regards", files)

    if kind == "question":
        name, email = rand.choice(CUSTOMERS)
        subject, body = rand.choice(QUESTIONS)
        return _message(f"{name} <{email}>", "questions@company.test", subject, f"{body}\n{name}", [])

    if kind == "unclear":
        # Sent to the catch-all with no hint of what it is: a person must route it.
        return _message("Reception <post@company.test>", "ai@company.test", "Scanned documents",
                        "Scanned from the printer.", [(f"scan_{rand.randint(1000, 9999)}.pdf", "Scanned document")])

    # unknown_sender: not on the allowed list, must be rejected
    return _message("Unknown <someone@unknown-sender.test>", "invoices@company.test", "Invoice",
                    "Pay now.", [(f"invoice_{rand.randint(1000, 9999)}.pdf", "Invoice")])


def deliver_fake_mail(new_dir: Path, rand: random.Random | None = None, kind: str | None = None) -> FakeMail:
    """Writes one fake mail into the mailbox's new/ folder, as an .eml file."""
    rand = rand or random.Random()
    kind = kind or rand.choices(list(MIX), weights=list(MIX.values()))[0]
    msg = make_mail(kind, rand)
    new_dir.mkdir(parents=True, exist_ok=True)
    name = f"{rand.randint(0, 16**8):08x}.eml"
    tmp = new_dir / f".{name}.tmp"
    tmp.write_bytes(msg.as_bytes())
    path = new_dir / name
    tmp.rename(path)  # appears complete, never half-written
    return FakeMail(kind, msg["Subject"], path)

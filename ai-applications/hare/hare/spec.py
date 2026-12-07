"""HARE answers customers' questions about their insurance coverage ("Am I covered if…?").

The mail handler hands HARE the customer's mail as plain text (From, Subject, the
question); HARE looks up the customer's policy, and Claude drafts a reply that
cites the clauses. An
employee checks and edits the draft, then sends it. HARE never answers a
customer by itself.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from aiapp_core import AppSpec, DisplayRow
from aiapp_core.fmt import money, needs_check, text
from aiapp_core.reader import ReadError, read_text_file

from .policies import Policy, find_policy

Covered = Literal["yes", "partly", "no", "unclear"]


class CoverageAnswer(BaseModel):
    customer: str = Field(description="The customer's name")
    policy_number: str | None = Field(description="The policy the answer is based on; null if none was found")
    question: str = Field(description="The customer's question in one short sentence")
    covered: Covered = Field(description="yes, partly (conditions or limits apply), no, or unclear")
    clauses: list[str] = Field(description="The clauses the answer rests on, e.g. '§4.2 Water damage'")
    currency: str | None
    deductible: float | None = Field(description="The deductible that applies, if any")
    reply: str = Field(description="The draft reply to the customer, in the customer's language, citing the clauses")
    issues: list[str] = Field(
        description="Why an employee must look closer before sending: no policy found, the question is not about "
        "coverage, the policy does not say, or the facts are unclear. Empty if the answer is clear."
    )


SYSTEM_PROMPT = """You are an insurance customer service assistant. A customer has asked a question about their coverage. You get their mail and, if one was found, their policy with numbered clauses.

Answer only from the policy text; never guess and never promise more than the policy says. Decide whether the situation is covered: yes, partly (covered with conditions or limits), no, or unclear. Cite the clause numbers you rely on, and mention the deductible when a claim would be covered.

Write `reply` as a short, friendly draft reply to the customer, in the language they wrote in, signed "Kind regards, Customer Service". An employee checks and edits it before it is sent.

Put anything that needs an employee in `issues`: no policy found for the sender, a question that is not about coverage, a situation the policy does not cover clearly, or missing facts. Leave `issues` empty when the answer is clear."""

USER_PROMPT = "Answer the customer's coverage question in this mail."

def _header(mail: str, name: str) -> str:
    m = re.search(rf"^{name}:[ \t]*(.*)$", mail, re.M | re.I)
    return m.group(1).strip() if m else ""


def _sender(mail: str) -> tuple[str, str | None]:
    """The mail's 'From: Mette Larsen <mette@x>' -> ('Mette Larsen', 'mette@x')."""
    sender = _header(mail, "From")
    m = re.match(r"(.*?)\s*<([^>]+@[^>]+)>", sender)
    if m:
        return m.group(1).strip().strip('"') or m.group(2), m.group(2)
    if "@" in sender:
        return sender, sender
    return "the customer", None


def context(files: list[Path]) -> str:
    """The customer's policy, looked up by the sender's email, for Claude to answer from."""
    try:
        mail = read_text_file(files[0])
    except ReadError:
        return ""
    name, email = _sender(mail)
    policy = find_policy(email)
    if policy is None:
        return f"No policy was found for the sender {name} <{email or 'unknown'}>."
    return "The customer's policy:\n" + policy.as_text()


_TOPICS = {
    "water": ("water", "leak", "washing machine", "vand", "vaskemaskine"),
    "bicycle": ("bike", "bicycle", "cykel"),
    "storm": ("storm", "roof", "tag"),
    "travel": ("travel", "trip", "cancel", "rejse", "aflys"),
    "accident": ("laptop", "dropped", "broke", "accident", "tabt"),
    "theft": ("burglary", "break-in", "indbrud", "stolen from my home"),
}
_COVERED_WORDS = {"yes": "Yes, this is covered", "partly": "This is partly covered", "no": "Unfortunately this is not covered"}


def _topic(question: str) -> str | None:
    q = question.lower()
    return next((t for t, words in _TOPICS.items() if any(w in q for w in words)), None)


def answer_from_policy(name: str, question: str, policy: Policy | None) -> CoverageAnswer:
    """The rule-based answer the dummy reader gives (no AI): the clause for the question's topic."""
    if policy is None:
        return CoverageAnswer(
            customer=name, policy_number=None, question=question, covered="unclear", clauses=[], currency=None,
            deductible=None, reply=f"Dear {name},\n\nThank you for your question. We will look into it and get back to you.\n\nKind regards, Customer Service",
            issues=["No policy found for the sender: find the customer by hand"],
        )
    topic = _topic(question)
    clauses = [c for c in policy.clauses if c.topic == topic]
    if topic is None:
        return CoverageAnswer(
            customer=name, policy_number=policy.number, question=question, covered="unclear", clauses=[],
            currency=policy.currency, deductible=None,
            reply=f"Dear {name},\n\nThank you for your question. We will look into it and get back to you.\n\nKind regards, Customer Service",
            issues=["Could not tell what the question is about"],
        )
    if not clauses:
        # The policy has no cover for this at all: not covered by this policy.
        return CoverageAnswer(
            customer=name, policy_number=policy.number, question=question, covered="no", clauses=[],
            currency=policy.currency, deductible=None,
            reply=(f"Dear {name},\n\nThank you for your question. Unfortunately your {policy.product.lower()} "
                   f"({policy.number}) does not include cover for this.\n\nKind regards, Customer Service"),
            issues=["Not in this policy: check whether the customer has another policy with us"],
        )
    main = next((c for c in clauses if c.covered != "no"), clauses[0])
    covered = main.covered
    cited = [f"{c.number} {c.title}" for c in clauses]
    deductible = policy.deductible if covered != "no" else None
    lines = [f"Dear {name},", "", f"{_COVERED_WORDS[covered]} under your {policy.product.lower()} ({policy.number})."]
    lines += [f"{c.number} {c.title}: {c.text}" for c in clauses]
    if deductible:
        lines.append(f"The deductible is {money(policy.currency, deductible)}.")
    lines += ["", "Kind regards, Customer Service"]
    return CoverageAnswer(
        customer=name, policy_number=policy.number, question=question, covered=covered, clauses=cited,
        currency=policy.currency, deductible=deductible, reply="\n".join(lines),
        issues=["Conditions apply: check them with the customer"] if covered == "partly" else [],
    )


def dummy_read(texts: list[str]) -> CoverageAnswer:
    """No AI: sender and question come from the mail text; the answer from the policy register."""
    mail = texts[0]
    name, email = _sender(mail)
    subject = _header(mail, "Subject")
    body = mail.split("\n\n", 1)[1].strip() if "\n\n" in mail else ""
    answer = answer_from_policy(name, f"{subject}\n{body}", find_policy(email))
    return answer.model_copy(update={"question": subject or body[:120] or "(no question)"})


_COVERED_LABEL = {"yes": "covered", "partly": "partly covered", "no": "not covered", "unclear": "unclear"}


def summarize(d: CoverageAnswer) -> str:
    where = f" ({', '.join(d.clauses)})" if d.clauses else ""
    base = f"{d.customer}: {_COVERED_LABEL[d.covered]}{where}."
    if d.issues:
        return needs_check(base, d.issues, "Check the draft reply before sending.")
    return f"{base} Draft reply ready to check and send."


def display(d: CoverageAnswer) -> list[DisplayRow]:
    return [
        DisplayRow("Customer", text(d.customer)),
        DisplayRow("Policy", text(d.policy_number)),
        DisplayRow("Question", text(d.question)),
        DisplayRow("Covered", _COVERED_LABEL[d.covered]),
        DisplayRow("Clauses", text(d.clauses)),
        DisplayRow("Deductible", money(d.currency, d.deductible) if d.deductible is not None else "—"),
        DisplayRow("To check", text(d.issues)),
    ]


SPEC = AppSpec(
    name="HARE",
    tagline="answers customers' coverage questions",
    color="#e11d48",
    files_per_job=1,
    file_roles=(),
    input_types=(".txt",),  # the customer's mail as plain text, no PDF
    task_description=lambda files: "Answer the customer's coverage question from their policy, and draft the reply.",
    output_model=CoverageAnswer,
    system_prompt=SYSTEM_PROMPT,
    user_prompt=USER_PROMPT,
    dummy_read=dummy_read,
    summarize=summarize,
    display=display,
    store_target="customer_reply",
    store_label="Send the reply",
    stored_text="The reply is sent to the customer.",
    context=context,
    editable_field="reply",
    editable_label="Reply to the customer (edit before sending)",
)

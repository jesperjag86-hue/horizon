"""Decides which AI app gets a mail's PDFs (plans/mail-handler-plan.md, section 3)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import parseaddr

from .config import Rules


@dataclass
class Attachment:
    name: str
    data: bytes


@dataclass
class Delivery:
    app: str  # HIRO | HIPPO | HORSE | HARE
    files: list[Attachment]  # HORSE: [old, new]


@dataclass
class Decision:
    outcome: str  # routed | needs-routing | rejected
    reason: str
    deliveries: list[Delivery] = field(default_factory=list)


def pdf_attachments(msg: EmailMessage) -> list[Attachment]:
    out = []
    for part in msg.iter_attachments():
        name = part.get_filename() or ""
        if part.get_content_type() == "application/pdf" or name.lower().endswith(".pdf"):
            out.append(Attachment(name or "attachment.pdf", part.get_payload(decode=True) or b""))
    return out


def mail_text(msg: EmailMessage) -> str:
    body = msg.get_body(preferencelist=("plain",))
    try:
        return (body.get_content() if body is not None else "").strip()
    except (LookupError, KeyError):
        return ""


def question_pdf(msg: EmailMessage) -> Attachment:
    """A customer's question has no attachment: the mail itself becomes the PDF HARE reads.
    The title (in the PDF's properties) names the sender, so HARE can find the policy."""
    from hashlib import sha1

    from aiapp_core.pdfgen import pdf_bytes

    sender, subject = msg.get("From", ""), msg.get("Subject", "")
    text = "\n".join([f"From: {sender}", f"To: {msg.get('To', '')}", f"Date: {msg.get('Date', '')}",
                      f"Subject: {subject}", "", mail_text(msg)])
    name = parseaddr(sender)[0] or parseaddr(sender)[1].split("@")[0]
    tag = sha1(str(msg.get("Message-ID", subject)).encode()).hexdigest()[:6]
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "customer"
    return Attachment(f"question_{slug}_{tag}.pdf", pdf_bytes(text, title=f"Question from {sender}: {subject}"))


def _domain(address: str) -> str:
    return parseaddr(address)[1].rsplit("@", 1)[-1].lower()


def _has_word(text: str, words: tuple[str, ...]) -> bool:
    t = text.lower()
    return any(w in t for w in words)


_PAIR_TOKENS = re.compile(r"(^|_)(old|new|gammel|ny|\d{4})(?=_|$)")


def is_pair(files: list[Attachment]) -> bool:
    """Two PDFs that are versions of the same policy, e.g. x_2025.pdf and x_2026.pdf."""
    if len(files) != 2:
        return False
    stems = [_PAIR_TOKENS.sub(r"\1", f.name.lower().removesuffix(".pdf")).strip("_") for f in files]
    return stems[0] == stems[1] and files[0].name != files[1].name


def old_first(files: list[Attachment]) -> list[Attachment]:
    def rank(f: Attachment) -> tuple[int, str]:
        n = f.name.lower()
        return (0 if "old" in n else 1 if "new" in n else 2, n)

    ranked = sorted(files, key=rank)
    return ranked if {rank(f)[0] for f in ranked} == {0, 1} else sorted(files, key=lambda f: f.name.lower())


def route(msg: EmailMessage, rules: Rules) -> Decision:
    sender_domain = _domain(msg.get("From", ""))
    if rules.allowed_sender_domains and sender_domain not in rules.allowed_sender_domains:
        return Decision("rejected", f"sender domain {sender_domain or '(none)'} is not allowed")

    pdfs = pdf_attachments(msg)
    subject = msg.get("Subject", "")
    recipients = [parseaddr(a)[1].lower() for a in msg.get_all("To", [])]

    # A customer's question (no attachments): to the questions address, from a
    # customer, or with question words. The mail itself goes to HARE as a PDF.
    if not pdfs:
        reason = next((f"sent to {r}" for r in recipients if rules.addresses.get(r) == "HARE"), "")
        if not reason and rules.senders.get(sender_domain) == "HARE":
            reason = f"known customer domain {sender_domain}"
        if not reason and _has_word(f"{subject} {mail_text(msg)}", rules.keywords.get("QUESTION", ())):
            reason = "a coverage question"
        if reason:
            return Decision("routed", f"{reason}; customer question", [Delivery("HARE", [question_pdf(msg)])])
        return Decision("needs-routing", "no PDF attachments")

    text = " ".join([subject] + [p.name.replace("_", " ") for p in pdfs])

    # 1. receiving address, 2. known sender, 4. keywords (3. comparison is applied below)
    target, reason = None, ""
    for r in recipients:
        if r in rules.addresses:
            target, reason = rules.addresses[r], f"sent to {r}"
            break
    if not target and sender_domain in rules.senders:
        target, reason = rules.senders[sender_domain], f"known sender {sender_domain}"
    comparison = is_pair(pdfs) or (len(pdfs) == 2 and _has_word(subject, rules.keywords.get("COMPARISON", ())))
    if not target and comparison:
        target, reason = "POLICY", "two versions of a policy"
    if not target:
        for app in ("HIRO", "POLICY"):
            if _has_word(text, rules.keywords.get(app, ())):
                target, reason = app, f"keyword for {app}"
                break
    if not target:
        return Decision("needs-routing", "no rule decided")

    if target == "POLICY":
        if comparison:
            return Decision("routed", f"{reason}; comparison of two policies", [Delivery("HORSE", old_first(pdfs))])
        target = "HIPPO"
    return Decision("routed", reason, [Delivery(target, [p]) for p in pdfs])

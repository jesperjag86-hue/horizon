"""HIRO reads supplier invoices. The employee checks the data and stores it in the finance system."""

from __future__ import annotations

from pydantic import BaseModel, Field

from aiapp_core import AppSpec, DemoSample, DisplayRow
from aiapp_core.fmt import first_number, money, needs_check, seed, text, words_from_name


class InvoiceData(BaseModel):
    supplier_name: str = Field(description="The supplier who sent the invoice")
    invoice_number: str | None
    invoice_date: str | None = Field(description="YYYY-MM-DD")
    due_date: str | None = Field(description="YYYY-MM-DD")
    currency: str | None = Field(description="ISO code, e.g. DKK")
    total_amount: float | None = Field(description="Total to pay, including VAT")
    vat_amount: float | None
    po_number: str | None = Field(description="Purchase order number, if the invoice has one")
    issues: list[str] = Field(
        description="Anything an employee must check before approving, e.g. a missing PO number, "
        "totals that don't add up, or text that could not be read. Empty if there is nothing."
    )


SYSTEM_PROMPT = """You read supplier invoices for a finance team. Extract the requested fields from the attached invoice PDF.

Use null for anything that is not on the invoice; never guess. Write dates as YYYY-MM-DD and amounts as plain numbers without currency symbols or thousands separators.

In `issues`, list in a few words each anything an employee must check before the invoice is approved: a missing purchase order number, totals or VAT that don't add up, a due date in the past, or parts of the document you could not read. Leave `issues` empty when the invoice is complete and consistent."""

USER_PROMPT = "Extract the invoice data from this PDF."


def summarize(d: InvoiceData) -> str:
    due = f", due {d.due_date}" if d.due_date else ""
    number = f" invoice {d.invoice_number}" if d.invoice_number else " invoice"
    base = f"{d.supplier_name}{number}: {money(d.currency, d.total_amount)}{due}."
    return needs_check(base, d.issues, "Needs a manual check.") if d.issues else f"{base} Ready to approve."


def display(d: InvoiceData) -> list[DisplayRow]:
    return [
        DisplayRow("Supplier", text(d.supplier_name)),
        DisplayRow("Invoice number", text(d.invoice_number)),
        DisplayRow("Invoice date", text(d.invoice_date)),
        DisplayRow("Due date", text(d.due_date)),
        DisplayRow("Total (incl. VAT)", money(d.currency, d.total_amount)),
        DisplayRow("VAT", money(d.currency, d.vat_amount)),
        DisplayRow("PO number", text(d.po_number)),
        DisplayRow("To check", text(d.issues)),
    ]


def dummy_read(titles: list[str]) -> InvoiceData:
    """Dummy result made up from the PDF title, e.g. 'Invoice 4471 from Nordlys Office Supplies'."""
    title = titles[0]
    n = seed(titles)
    total = round(1000 + (n % 40000) + (n % 100) / 100, 2)
    has_po = n % 3 != 0
    return InvoiceData(
        supplier_name=words_from_name(title, drop=("invoice", "creditnote", "credit", "note", "cn", "faktura")),
        invoice_number=first_number(title),
        invoice_date="2026-11-20",
        due_date="2026-12-15",
        currency="DKK",
        total_amount=total,
        vat_amount=round(total * 0.2, 2),
        po_number=f"PO-{n % 9000 + 1000}" if has_po else None,
        issues=[] if has_po else ["The PO number is missing"],
    )


SPEC = AppSpec(
    name="HIRO",
    tagline="Invoice reader",
    color="#1d4ed8",
    files_per_job=1,
    file_roles=(),
    task_description=lambda files: "Read supplier, invoice number, amounts and due date, and check the invoice is complete.",
    output_model=InvoiceData,
    system_prompt=SYSTEM_PROMPT,
    user_prompt=USER_PROMPT,
    dummy_read=dummy_read,
    summarize=summarize,
    display=display,
    store_target="finance_system",
    store_label="Store in the finance system",
    stored_text="The invoice data is stored in the finance system.",
    demo_samples=(
        DemoSample((("fjordtech_invoice_A-2209.pdf", "Invoice A-2209 from Fjordtech ApS"),)),
        DemoSample((("nordlys_office_invoice_4471.pdf", "Invoice 4471 from Nordlys Office Supplies"),)),
        DemoSample((("mortensen_el_invoice_10234.pdf", "Invoice 10234 from Mortensen El"),)),
        DemoSample((("bakken_transport_creditnote_CN-118.pdf", "Credit note CN-118 from Bakken Transport"),)),
    ),
    demo_start=("ready", "running"),
)

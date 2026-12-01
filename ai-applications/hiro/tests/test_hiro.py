from pathlib import Path

from aiapp_core.flowtest import run_flow
from hiro.spec import SPEC, InvoiceData, summarize


def invoice(**kw) -> InvoiceData:
    base = dict(supplier_name="Nordlys Office", invoice_number="4471", invoice_date="2026-11-20",
                due_date="2026-12-15", currency="DKK", total_amount=12480.0, vat_amount=2496.0,
                po_number="PO-1234", issues=[])
    return InvoiceData(**{**base, **kw})


def test_summary_of_a_complete_invoice():
    assert summarize(invoice()) == "Nordlys Office invoice 4471: DKK 12,480, due 2026-12-15. Ready to approve."


def test_summary_when_something_must_be_checked():
    s = summarize(invoice(po_number=None, issues=["The PO number is missing"]))
    assert s == "Nordlys Office invoice 4471: DKK 12,480, due 2026-12-15. The PO number is missing. Needs a manual check."


def test_full_flow(tmp_path: Path):
    sent = run_flow(SPEC, tmp_path, ["nordlys_office_invoice_4471.pdf"])
    assert sent["post"]["title"] == "nordlys_office_invoice_4471.pdf"
    assert sent["ready"]["result"].startswith("Nordlys Office invoice 4471: DKK ")

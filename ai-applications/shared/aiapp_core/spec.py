"""What makes HIRO, HIPPO and HORSE different from each other."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Generic, TypeVar

from pydantic import BaseModel

DataT = TypeVar("DataT", bound=BaseModel)


@dataclass(frozen=True)
class DisplayRow:
    """One row of extracted data on the result page."""

    label: str
    value: str


@dataclass(frozen=True)
class AppSpec(Generic[DataT]):
    # Identity (must match the app's name in Horizon: HIRO, HIPPO or HORSE)
    name: str
    tagline: str
    color: str

    # Input: how many PDFs make one task (HORSE compares two).
    files_per_job: int
    # File labels when there is more than one PDF, e.g. ("old policy", "new policy").
    file_roles: tuple[str, ...]

    # What the app is asked to do; sent to Horizon as the task description.
    task_description: Callable[[list[str]], str]

    # Reading
    output_model: type[DataT]
    system_prompt: str
    user_prompt: str
    # Dummy reading (no AI): make up plausible data from the PDF title(s).
    dummy_read: Callable[[list[str]], DataT]

    # Turning the data into the short result shown in Horizon, and whether a
    # person must check it ("Needs a manual check.").
    summarize: Callable[[DataT], str]
    display: Callable[[DataT], list[DisplayRow]]

    # Storing: where the result goes when the employee presses Store.
    store_target: str
    store_label: str
    stored_text: str

    # The files the app takes: PDFs (HIRO, HIPPO, HORSE), or plain text (HARE: the
    # customer's mail as text). Anything else in the inbox is rejected.
    input_types: tuple[str, ...] = (".pdf",)
    # Optional: more for Claude to read with the PDF, e.g. HARE adds the customer's
    # policy. Gets the PDF files; returns plain text (or "" for nothing).
    context: Callable[[list[Path]], str] | None = None
    # Optional: a text field of the data the employee may edit before storing
    # (HARE: the draft reply). Shown as a text box on the result page.
    editable_field: str | None = None
    editable_label: str = ""
    # Optional: other apps may look stored results up by this field of the data
    # (HIPPO: policy_number, so HIRO can check an invoice line against the policy).
    # GET /api/records?value=..., with the INBOX_TOKEN. In demo mode demo_records
    # (a stand-in for the system the results are stored in) are searched too.
    lookup_field: str | None = None
    demo_records: Callable[[], list[dict[str, Any]]] | None = None

    def parse_data(self, raw: str) -> DataT:
        return self.output_model.model_validate_json(raw)

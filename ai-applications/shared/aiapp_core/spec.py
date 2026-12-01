"""What makes HIRO, HIPPO and HORSE different from each other."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Generic, TypeVar

from pydantic import BaseModel

DataT = TypeVar("DataT", bound=BaseModel)


@dataclass(frozen=True)
class DisplayRow:
    """One row of extracted data on the result page."""

    label: str
    value: str


@dataclass(frozen=True)
class DemoSample:
    """A sample document for demo mode: (file name, PDF title) for each PDF in one task."""

    files: tuple[tuple[str, str], ...]

    @property
    def title(self) -> str:
        return " vs ".join(name for name, _ in self.files)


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

    # Demo mode: sample documents the app feeds into its own inbox, and the
    # tasks a "Reset demo" starts with ("ready", "running" or "completed").
    demo_samples: tuple[DemoSample, ...] = ()
    demo_start: tuple[str, ...] = ("ready", "running")

    def parse_data(self, raw: str) -> DataT:
        return self.output_model.model_validate_json(raw)

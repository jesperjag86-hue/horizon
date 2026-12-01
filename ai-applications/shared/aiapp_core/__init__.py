"""Shared building blocks for the Horizon AI applications (HIRO, HIPPO, HORSE).

Each AI application is its own deployable service. It describes what it
reads and stores with an `AppSpec`; this package supplies the rest:

- an inbox watcher that picks up PDFs from a folder,
- a reader that sends the PDFs to Claude (or a fake reader for demos),
- a client that reports each task to Horizon, with a retry queue,
- the result pages where employees check and store results, with login.
"""

from .spec import AppSpec, DemoSample, DisplayRow
from .web import create_app

__all__ = ["AppSpec", "DemoSample", "DisplayRow", "create_app"]

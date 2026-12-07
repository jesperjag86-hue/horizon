"""Reading PDFs: with Claude, or with a fake reader for demos and tests."""

from __future__ import annotations

import base64
import logging
from pathlib import Path
from typing import Any, Protocol

import anthropic
from pydantic import BaseModel
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from .spec import AppSpec

log = logging.getLogger("aiapp.reader")

# Requests above this size are rejected by the API (32 MB request limit).
MAX_PDF_BYTES = 30 * 1024 * 1024


class ReadError(Exception):
    """The PDF could not be read. The message is shown to employees."""


class Reader(Protocol):
    name: str

    def read(self, spec: AppSpec[Any], files: list[Path]) -> BaseModel: ...


def pdf_title(path: Path) -> str:
    """The PDF's title: the Title in its document properties, else the first
    line of text on page 1, else the file name. Raises ReadError if the file
    is not a readable PDF."""
    try:
        pdf = PdfReader(str(path))
        if pdf.is_encrypted:
            raise ReadError(f"{path.name} is password protected")
        title = (pdf.metadata.title if pdf.metadata else None) or ""
        if not title.strip() and pdf.pages:
            text = pdf.pages[0].extract_text() or ""
            title = next((line for line in text.splitlines() if line.strip()), "")
    except ReadError:
        raise
    except (PdfReadError, ValueError, KeyError, OSError) as e:
        raise ReadError(f"{path.name} is not a readable PDF") from e
    title = " ".join(title.split())[:120]
    return title or path.stem


MAX_TEXT_CHARS = 100_000


def read_text_file(path: Path) -> str:
    """A text input (HARE: the customer's mail). Raises ReadError if it isn't text."""
    try:
        data = path.read_bytes()
        if len(data) > MAX_PDF_BYTES:
            raise ReadError(f"{path.name} is larger than {MAX_PDF_BYTES // (1024 * 1024)} MB")
        return data.decode("utf-8")[:MAX_TEXT_CHARS]
    except UnicodeDecodeError as e:
        raise ReadError(f"{path.name} is not a readable text file") from e
    except OSError as e:
        raise ReadError(f"{path.name} could not be read") from e


def is_text(path: Path) -> bool:
    return path.suffix.lower() == ".txt"


class DummyReader:
    """No AI: reads only the PDF title(s), or the whole text of a text file, and makes
    up a plausible result from that. For demos and tests; it costs nothing."""

    name = "dummy"

    def read(self, spec: AppSpec[Any], files: list[Path]) -> BaseModel:
        titles = [read_text_file(f) if is_text(f) else pdf_title(f) for f in files]
        log.info("Dummy reader: titles %s", titles)
        return spec.dummy_read(titles)


class ClaudeReader:
    """Sends the PDF(s) to Claude and gets the app's data model back, validated."""

    name = "claude"

    def __init__(self, model: str, effort: str, client: anthropic.Anthropic | None = None):
        self.model = model
        self.effort = effort
        # Credentials come from the environment: ANTHROPIC_API_KEY,
        # ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
        self.client = client or anthropic.Anthropic()

    def _content(self, spec: AppSpec[Any], files: list[Path]) -> list[dict[str, Any]]:
        content: list[dict[str, Any]] = []
        for i, f in enumerate(files):
            if is_text(f):
                # Plain text (HARE: the customer's mail): sent as text, nothing to convert.
                content.append({"type": "text", "text": f"File {i + 1}: {f.name}\n\n{read_text_file(f)}"})
                continue
            data = f.read_bytes()
            if len(data) > MAX_PDF_BYTES:
                raise ReadError(f"{f.name} is larger than {MAX_PDF_BYTES // (1024 * 1024)} MB")
            role = f" ({spec.file_roles[i]})" if len(files) > 1 and i < len(spec.file_roles) else ""
            content.append({"type": "text", "text": f"File {i + 1}{role}: {f.name}"})
            content.append(
                {
                    "type": "document",
                    "source": {
                        "type": "base64",
                        "media_type": "application/pdf",
                        "data": base64.standard_b64encode(data).decode(),
                    },
                }
            )
        extra = spec.context(files) if spec.context else ""
        if extra:
            content.append({"type": "text", "text": extra})
        content.append({"type": "text", "text": spec.user_prompt})
        return content

    def read(self, spec: AppSpec[Any], files: list[Path]) -> BaseModel:
        try:
            response = self.client.beta.messages.parse(
                model=self.model,
                max_tokens=16000,
                system=spec.system_prompt,
                messages=[{"role": "user", "content": self._content(spec, files)}],
                output_format=spec.output_model,
                output_config={"effort": self.effort},
                # If Claude's safety classifiers decline, retry on Anthropic's
                # recommended fallback model instead of failing.
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except anthropic.BadRequestError as e:
            # e.g. a damaged or password-protected PDF
            raise ReadError(f"the AI service could not read the file ({e.message})") from e
        except anthropic.AuthenticationError as e:
            raise ReadError("the AI service rejected the API key") from e
        except anthropic.RateLimitError as e:
            raise ReadError("the AI service is busy (rate limited); try again later") from e
        except anthropic.APIStatusError as e:
            raise ReadError(f"the AI service returned an error ({e.status_code})") from e
        except anthropic.APIConnectionError as e:
            raise ReadError("the AI service could not be reached") from e

        log.info("Claude read %s (request %s, model %s)", [f.name for f in files], response._request_id, response.model)
        if response.stop_reason == "refusal":
            raise ReadError("the AI declined to read this file")
        if response.stop_reason == "max_tokens":
            raise ReadError("the file was too long to read completely")
        if response.parsed_output is None:
            raise ReadError("the AI did not return the expected data")
        return response.parsed_output


def make_reader(use_claude: bool, model: str, effort: str) -> Reader:
    return ClaudeReader(model, effort) if use_claude else DummyReader()

# Contracts: the APIs between Horizon's parts

Each file is one API between two parts. Both sides are tested against it, so changing a
field on one side fails a test until the file and the other side follow.

| File | Who answers | Who calls | Tests |
|---|---|---|---|
| `tasks.openapi.yaml` | the board (`dashboard/app/api/v1/tasks`) | every AI app (`backend/integrations/horizon.py`), the mail handler (`mail_router/horizon.py`) | `dashboard/tests/contracts.test.ts`; each project's `tests/test_contracts.py` |
| `inbox.openapi.yaml` | every AI app (`POST /inbox`) | the mail handler (`mail_router/apps.py`) | each project's `tests/test_contracts.py` |
| `app.openapi.yaml` | every AI app; the mail handler (demo controls, health) | the board ("Show the flow", the demo bar) | each project's `tests/test_contracts.py`; `dashboard/tests/contracts.test.ts` |

The projects find this folder next to them (`../horizon/contracts`), or at `HORIZON_CONTRACTS`.
Without it their contract tests are skipped, so a project still tests on its own.

## Changing a contract

- **Additive within `/v1`:** add an optional field, a new status the callers may ignore, a new endpoint.
- **Anything else is `/v2`:** removing or renaming a field, making a field required, or changing a meaning. Serve `/v2` next to `/v1` until every caller has moved.
- **Change the file first,** then the side that answers, then the callers, so the tests lead.

## The task statuses and the board's columns

| Status | Column | Set by |
|---|---|---|
| `RECEIVED` | Mailbox | mail handler: a mail arrived |
| `PROCESSING` | Processing | mail handler: classifying it, handing it over |
| `STAGED` | Staging | AI app: took the card over (`mailTask`), waiting to be read |
| `RUNNING` | Running | AI app: reading |
| `READY` | Ready (Overdue after 3 days) | AI app: read; a person checks and stores it |
| `FAILED` | Failure | mail handler (could not route) or AI app (could not read) |
| `DONE` | Completed tab | AI app: a person stored it (`completedBy`); mail handler: routed |

`READY` and `DONE` are only allowed in that order: DONE while STAGED or RUNNING is refused (409). A DONE task never changes again.

## The kinds of events in a flow (`GET /api/runs/{id}/flow`)

| Kind | What happened |
|---|---|
| `mail` | the mail's date, as the mail handler read it |
| `received` | the app got the files (`POST /inbox`) |
| `read` | a read started (Read again starts another) |
| `step` | a pipeline step without an LLM call (parsing, a check, the cache) |
| `llm` | a step that called a language model: provider, model, tokens |
| `ready` | a read finished, with its result line or why it failed |
| `correction` | a person corrected a value |
| `stored` | a person stored the result |

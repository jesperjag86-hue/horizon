# AI applications: HIPPO, HORSE and HARE

Three AI applications that read PDFs, report their tasks to the Horizon board, and let employees check and store the results. They follow the integration plan in [`../docs/plans/ai-app-integration-plan.md`](../docs/plans/ai-app-integration-plan.md).

| App | Reads | Store means | Port |
|---|---|---|---|
| **HIPPO** | insurance policy PDFs (UW lines): extracts the key features | storing the features in the administrative tool | 8002 |
| **HORSE** | an old and a new policy PDF: finds the differences | storing the comparison on the policy | 8003 |
| **HARE** | a customer's question ("Am I covered if…?"): looks up their policy and drafts a reply citing the clauses | the employee edits the draft and sends it to the customer | 8005 |

**HARE and customer questions.** A question arrives as a mail without attachments. The mail handler hands HARE the mail itself as **plain text** (`question_<name>.txt`: From, To, Date, Subject and the customer's words), with no conversion to PDF; HARE takes only text files (`input_types` in its spec), the other apps only PDFs. The card in Horizon is titled with the mail's subject. HARE finds the customer's policy by the sender's email (the demo register is `hare/hare/policies.py`; in production, the policy system or what HIPPO stored), and Claude drafts the reply from the policy only, citing the clause numbers. The result page shows the draft in a text box: the employee edits it and presses **Send the reply**. HARE never answers a customer by itself; with no policy found, or a question the policy doesn't settle, the result says "Check the draft reply before sending".

Each app is a **separate service**. It has its own Python project, settings, database, inbox folder, port and Docker image, so it can be deployed, restarted and updated without the others or Horizon.

## How a PDF flows through an app

```
 inbox/  ──▶  the app picks up the PDF        ──▶  Horizon: card in Staging
                                                     (POST, status STAGED)
              starts reading it with Claude   ──▶  Horizon: card in Running
              (or the dummy reader)                 (PATCH, status RUNNING)
         ──▶  result ready                    ──▶  Horizon: card in Ready, with the result
                                                     and a link to this app's result page
                                                     (PATCH, status READY, result, resultUrl)
 employee clicks the card in Horizon  ──▶  the app's result page  ──▶  [Store]
         ──▶  result stored                   ──▶  Horizon: card in Completed, "by Anna Jensen"
                                                     (PATCH, status DONE, completedBy)
```

- **Getting PDFs in: only through the mailbox.** The mail handler puts each PDF in the app's `inbox/` folder, with a small note saying which mail it came from (`<file>.pdf.mail.json`; for HORSE, a folder with the two PDFs and `mail.json`).
  - **The rule:** an app **rejects any PDF without that note**: it goes to `data/rejected/`, and nothing is sent to Horizon. `MAIL_ONLY=false` turns this off, for testing by hand only.
  - **Where it shows:** the note travels with the task, so the result page shows "✉ Received by mail from …" with a link to the mail, and Horizon's task description says the same.
  - **HORSE's order:** if the names contain `old` and `new`, those decide which file is old; otherwise the file that sorts first is the old one, for example `*_2025.pdf` before `*_2026.pdf`.
  - **Half-copied files:** a file is picked up once it hasn't changed for 3 seconds, so they're never read.
- **What happens to the files:** processed PDFs are kept in `data/done/<id>/` and can be opened from the result page. Anything that isn't a valid input (not a PDF, or a HORSE folder with too many PDFs) goes to `data/rejected/`.
- **If reading fails** (a damaged or password-protected PDF, or an AI error): the task is still reported as ready, with "Could not read the PDF: … Needs a manual check.". The result page then has a **Mark as handled** button instead of Store.
- **If Horizon is down:** every call to Horizon goes through an outbox (a queue in the app's database) and is retried with back-off, in order. The app keeps reading and storing; Horizon catches up when it's back. The app's start page shows how many updates are waiting.

**HIPPO's stored policies for HIRO.** HIRO checks each line of a premium invoice against the policy HIPPO stored: `GET /api/records?value=<policy number>` on HIPPO, with the `INBOX_TOKEN` the apps share (`lookup_field` in the app's spec, `aiapp_core/web.py`). In demo mode HIPPO also knows the policies of HIRO's sample premium invoices (`hippo/register.py`, a stand-in for the administrative tool).

**HIRO (invoices) is not here.** It is the separate hiro project, with its own reading (its pipeline and `hyperparams.py`), its own database and its own page; Horizon only builds and starts it (see the main README). It takes PDFs from the mail handler the same way as these apps (`POST /inbox`).

## Reading with Claude

The apps send the PDF(s) to Claude (`claude-opus-5-5` by default) and get the data back as structured output. That means validated JSON in the app's own schema: invoice fields, policy features, or a list of changes. The short result text shown in Horizon is built from that data.

- **When Claude is used:** with `AI_READER=auto` (the default), the app uses Claude when `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) is set. Otherwise it uses the **dummy reader**. `AI_READER=claude` always uses Claude, including with credentials from `ant auth login`; `AI_READER=dummy` never does.
- **The dummy reader** (no AI, no cost) opens the PDF and reads only its **title**: the Title in the PDF's document properties, or else the first line of text on page 1, or else the file name. From that title it makes up a plausible result, for example supplier "Nordlys Office Supplies" and invoice number "4471" from the title *Invoice 4471 from Nordlys Office Supplies*. The amounts and other details are invented. If the file is not a readable PDF, or is password protected, the task fails with "Needs a manual check", just as with Claude. The result page says "dummy result: only the PDF title was read (no AI)".
- **Refusals:** if Claude's safety classifiers decline a request, the API retries it on Anthropic's recommended fallback model (server-side `fallbacks: "default"`). If every model declines, the task is reported as "Needs a manual check".
- **Costs money:** each PDF is one Claude API request, billed by tokens. A typical invoice or policy is a few pages. Use `AI_READER=dummy` for demos.
- **Not for sensitive personal data in results:** the result text is visible to everyone in Horizon. The prompts ask for business data only.
- **Tuning:** `CLAUDE_MODEL` and `CLAUDE_EFFORT` (`low`, `medium`, `high`; default `medium`) can be changed per app.

The prompts and data schemas are in each app's `spec.py`, for example [`hippo/hippo/spec.py`](hippo/hippo/spec.py).

## Demo mode

With `DEMO_MODE=true` an app runs the normal flow with dummy data. Use it together with Horizon's demo mode (see the main README):
- **No samples of its own:** the app never creates PDFs itself. In demo mode too, all its work arrives through the mailbox.
- **Dummy reading:** the app always uses the dummy reader, even when a Claude key is set, and takes 8–22 seconds per task, so cards spend a while in Running.
- **One-click login:** the login page offers a button for each user in `APP_USERS`.
- **Demo controls:** Horizon's controls reach the app through `/demo/pause`, `/demo/resume`, `/demo/reset` and `/demo/status`. These need the header `x-demo-token` to equal `DEMO_CONTROL_TOKEN`, and exist only in demo mode.
- **Reset:** clears the app's data. New work arrives through the mailbox.

Never use demo mode in production: anyone can log in without a password.

## The mail handler

The mail handler is the separate **mailhandler** project (`MAILHANDLER_PROJECT_DIR` in `deploy/docker/.env`; default `../mailhandler`, next to Horizon). Its mail router reads Outlook-style `.eml` files from the project's `data/mailbox/Inbox`, sorts each mail with Gemini (or its keyword rules without a key), and hands it to the right app's `POST /inbox`:

| Topic | Goes to | What is sent |
|---|---|---|
| Invoice | HIRO | each PDF as its own task |
| New policy | HIPPO | each PDF as its own task |
| Compare policy | HORSE | exactly two PDFs as one task, old first |
| Q&A | HARE | the mail itself as a `.txt` file |
| Other | a person | nothing; the card goes to **Failure** |

Every mail gets a card `mail-<id>` in Horizon (**Mailbox**, then **Processing**); the app that gets the files takes the card over. Routed mails are filed in `data/mailbox/Inbox/Processed/<Topic>`; a mail that failed stays in the Inbox, flagged `Failed`. Its README has the details and the settings (`hyperparams.py`).

`make up` and `make dev` (project root) build and start it with Horizon and the apps. It is the only way files reach the apps: drop `.eml` files into the project's `data/mailbox/Inbox` and it routes them within `MAIL_POLL_SECONDS`. In demo mode it answers Horizon's demo controls: **Reset demo** empties the mailbox and puts the mails in the project's `data/demo_mails` back in the Inbox, **New task now** adds one of them, and **Pause** stops it picking up mail.

## Run and develop

Everything runs in Docker from the project root; see [How to run](../README.md#how-to-run) in the main README.

```bash
make dev           # all services; changes in ai-applications/ reload the apps by themselves
make test-python   # the tests of shared, hippo, horse and hare (the mail handler: in its own project)
make logs s=hippo  # one app's logs
```

In `make dev` the `ai-applications` folder is mounted into the containers, and each app runs with `uvicorn --reload` in its own environment, built by uv from the lock files. Log in to the apps with the users in `APP_USERS` (the demo accounts, `anna@horizon.demo` / `demo`).

## Settings

All settings are environment variables. With `make up` / `make dev` they come from `deploy/docker/.env` via `deploy/docker/docker-compose.yml`. (Run on its own, an app also reads a `.env` file in its folder; real environment variables win.)

| Variable | Default | What it is |
|---|---|---|
| `PORT` | 8001 / 8002 / 8003 | Port the app listens on |
| `PUBLIC_URL` | `http://localhost:<PORT>` | Address employees use to reach the app. The links sent to Horizon start with it. |
| `DATA_DIR` | `./data` | Holds `inbox/`, `processing/`, `done/`, `rejected/` and `app.db` |
| `HORIZON_URL` | — | Horizon's address, for example `https://horizon.example`. Without it, nothing is sent (the calls wait in the outbox). |
| `HORIZON_API_KEY` | — | This app's key from Horizon's Admin page |
| `AI_READER` | `auto` | `auto`, `claude` or `dummy` (see above; `mock` still works as an old name for `dummy`) |
| `ANTHROPIC_API_KEY` | — | Claude API key |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Claude model |
| `CLAUDE_EFFORT` | `medium` | Reasoning effort |
| `APP_USERS` | — | Who may log in: `email|Name|password;email|Name|password` |
| `SESSION_SECRET` | random | Signs the login cookie. Set it, or everyone is logged out on restart. |
| `POLL_SECONDS` | `5` | How often the inbox and the outbox are checked |
| `DEMO_MODE` | `false` | Demo mode (see above) |
| `DEMO_CONTROL_TOKEN` | — | Shared secret for Horizon's demo controls; the same value as Horizon's |
| `READ_WORKERS` | `2` | How many PDFs the app reads at the same time; the rest wait (Horizon: **Staging**). 1 in the Docker demo. |
| `MAIL_ONLY` | `true` | Accept only PDFs that came through the mailbox (with the mail handler's note) |

## Deploy

**Everything at once:** `make up` in the project root builds and starts Horizon, the AI apps and the mail handler with Docker Compose. See the [main README](../README.md#how-to-run). The rest of this section is about running one app on its own.

**Hand-over by HTTP:** with `INBOX_TOKEN` set, each app accepts PDFs at `POST /inbox` (multipart: `files` = the PDF(s), `note` = the mail note as JSON, header `Authorization: Bearer <INBOX_TOKEN>`). The mail handler always hands over this way (`HIRO_INBOX`, `HIPPO_INBOX`, `HORSE_INBOX`, `HARE_INBOX`). It checks every target app's `/health` first; if one can't be reached, nothing is sent and the mail stays in its Inbox, flagged `Failed`, until a person clears the flag.


Each app has its own Docker image. Build from the `ai-applications` folder, because the image includes the shared code:

```bash
cd ai-applications
docker build -f hippo/Dockerfile -t horizon-hippo .
docker run -d -p 8002:8002 -v hippo-data:/data --env-file hippo/.env \
  -e PUBLIC_URL=https://hippo.example -e HORIZON_URL=https://horizon.example horizon-hippo
```

The same goes for `horse/Dockerfile` (port 8003) and `hare/Dockerfile` (port 8005).

- **Keep `/data` on a persistent volume.** It holds the database and the PDFs.
- **Delivering PDFs:** the inbox is `/data/inbox`. Mount a shared folder there, or let a scanner or email robot write into the volume.
- **Run one instance per app.** The database is SQLite and the inbox is a folder, so the app is not meant to run as several copies.
- **Health check:** `GET /health` returns JSON with the reader in use and how many Horizon updates are waiting or were refused.
- **Before production:** put the apps behind HTTPS, use real accounts (see *Open points* below), and set `SESSION_SECRET`.

## Project layout

```
ai-applications/
  shared/                 aiapp-core: code all three apps use
    aiapp_core/
      spec.py             AppSpec: what makes an app (schema, prompts, summary, store)
      worker.py           inbox → read → report to Horizon (background thread)
      inbox.py            finds settled PDFs; HORSE pairs (old first)
      reader.py           Claude reader (structured output) and dummy reader (PDF title only)
      horizon.py          Horizon calls via the outbox, in order, with retries
      db.py               SQLite: jobs, stored results, outbox
      web.py, templates/  login, result list, result page with Store, /health
      testing.py, flowtest.py   test helpers and the end-to-end flow test
    tests/
  hippo/  hippo/spec.py   policy features   · Dockerfile · .env.example · tests/
  horse/  horse/spec.py   policy comparison (two PDFs)
  hare/   hare/spec.py    coverage answers and the draft reply; hare/policies.py: the demo policy register
```

**Shared code and independent deploys:** a change in `shared/` reaches an app only when that app is rebuilt and redeployed. So the apps can run different versions; keep the Horizon API calls compatible.

## Tests

```bash
make test-python   # from the project root: all four packages, in Docker
```

The tests make no network calls and no Claude API calls. The Claude reader is tested with a fake client that checks what would be sent.

## Open points

- **Storing is a stand-in.** Store saves the result in the app's own database (`stored_results` table, see `Database.store` in `shared/aiapp_core/db.py`). Connect the real finance system, administrative tool, or policy system there.
- **Login is simple.** Users and passwords come from `APP_USERS`. For production, use the company's single sign-on (open question 3 in the integration plan).
- **Real Claude reading has not yet been run against real documents.** Tune the prompts in each `spec.py` on a set of real, anonymised PDFs before going live.

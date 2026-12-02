# AI applications: HIRO, HIPPO and HORSE

Three AI applications that read PDFs, report their tasks to the Horizon board, and let employees check and store the results. They follow the integration plan in [`../plans/ai-app-integration-plan.md`](../plans/ai-app-integration-plan.md).

| App | Reads | Store means | Port |
|---|---|---|---|
| **HIRO** | supplier invoice PDFs | storing the invoice data in the finance system | 8001 |
| **HIPPO** | insurance policy PDFs (UW lines): extracts the key features | storing the features in the administrative tool | 8002 |
| **HORSE** | an old and a new policy PDF: finds the differences | storing the comparison on the policy | 8003 |

Each app is a **separate service**. It has its own Python project, settings, database, inbox folder, port and Docker image, so it can be deployed, restarted and updated without the others or Horizon.

## How a PDF flows through an app

```
 inbox/  ──▶  the app picks up the PDF        ──▶  Horizon: card in Running (orange)
              reads it with Claude                  (POST, status RUNNING)
              (or the dummy reader)
         ──▶  result ready                    ──▶  Horizon: card in Ready (green), with the result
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

## Reading with Claude

The apps send the PDF(s) to Claude (`claude-opus-5-5` by default) and get the data back as structured output. That means validated JSON in the app's own schema: invoice fields, policy features, or a list of changes. The short result text shown in Horizon is built from that data.

- **When Claude is used:** with `AI_READER=auto` (the default), the app uses Claude when `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) is set. Otherwise it uses the **dummy reader**. `AI_READER=claude` always uses Claude, including with credentials from `ant auth login`; `AI_READER=dummy` never does.
- **The dummy reader** (no AI, no cost) opens the PDF and reads only its **title**: the Title in the PDF's document properties, or else the first line of text on page 1, or else the file name. From that title it makes up a plausible result, for example supplier "Nordlys Office Supplies" and invoice number "4471" from the title *Invoice 4471 from Nordlys Office Supplies*. The amounts and other details are invented. If the file is not a readable PDF, or is password protected, the task fails with "Needs a manual check", just as with Claude. The result page says "dummy result: only the PDF title was read (no AI)".
- **Refusals:** if Claude's safety classifiers decline a request, the API retries it on Anthropic's recommended fallback model (server-side `fallbacks: "default"`). If every model declines, the task is reported as "Needs a manual check".
- **Costs money:** each PDF is one Claude API request, billed by tokens. A typical invoice or policy is a few pages. Use `AI_READER=dummy` for demos.
- **Not for sensitive personal data in results:** the result text is visible to everyone in Horizon. The prompts ask for business data only.
- **Tuning:** `CLAUDE_MODEL` and `CLAUDE_EFFORT` (`low`, `medium`, `high`; default `medium`) can be changed per app.

The prompts and data schemas are in each app's `spec.py`, for example [`hiro/hiro/spec.py`](hiro/hiro/spec.py).

## Demo mode

With `DEMO_MODE=true` an app runs the normal flow with dummy data. Use it together with Horizon's demo mode (see the main README):
- **No samples of its own:** the app never creates PDFs itself. In demo mode too, all its work arrives through the mailbox.
- **Dummy reading:** the app always uses the dummy reader, even when a Claude key is set, and takes 8–22 seconds per task, so cards spend a while in Running.
- **One-click login:** the login page offers a button for each user in `APP_USERS`.
- **Demo controls:** Horizon's controls reach the app through `/demo/pause`, `/demo/resume`, `/demo/reset` and `/demo/status`. These need the header `x-demo-token` to equal `DEMO_CONTROL_TOKEN`, and exist only in demo mode.
- **Reset:** clears the app's data. New work arrives through the mailbox; the mail handler's reset sends the starting mails.

Never use demo mode in production: anyone can log in without a password.

## Fake mail handler (development)

[`mailhandler/`](mailhandler/) stands in for the mail handler from [the plan](../plans/mail-handler-plan.md), so the whole chain can run on one machine: **mail in → routed → AI app reads → Horizon → a person validates**.

- **Fake incoming mail:** about every `MAIL_EVERY_SECONDS` (30 s by default), it writes a realistic `.eml` mail with PDF attachments into its dev mailbox, `mailhandler/data/mailbox/new/`. The mix is:

  | Kind of mail | Share | Becomes |
  |---|---|---|
  | Invoices to `invoices@` | 40% | HIRO tasks, one per PDF |
  | Policies to `policies@` | 25% | HIPPO tasks |
  | Renewals with the old and new policy | 20% | one HORSE task, with the old policy first |
  | Unclear mails to the catch-all `ai@` | 10% | "needs routing" for a person |
  | Mails from unknown senders | 5% | rejected |

  Supplier, invoice and policy numbers are random, so the files are never the same twice. You can also drop your own `.eml` files into `new/`.
- **Running:** a new mail first shows as **Running…** on the mailbox page for about 5 seconds (`MAIL_PROCESSING_SECONDS`, 0 = at once), then it is routed and moved.
- **Routing:** the rules in [`mailhandler/routing.toml`](mailhandler/routing.toml), in the plan's order: receiving address, known sender, two versions of a policy, keywords. There is no AI classification in the dev version: what the rules can't decide goes to `needs-routing/`.
- **Delivery:** each PDF is written into the right app's inbox folder, `hiro/data/inbox` and so on. HORSE gets a folder with both PDFs. Files appear complete or not at all.
- **Filing:** handled mails move to `processed/`, `needs-routing/` or `rejected/`. Every decision is logged in `routing-log.jsonl`, with time, sender, outcome, reason, app and files.
- **The mailbox page (http://localhost:8004):**
  - every mail with sender, subject, attachments, where it went and why
  - counts, including the share routed automatically
  - a **Needs routing** tab
- **"Needs routing" in Horizon:** a mail the rules can't route becomes a green **MAIL** card on the Horizon board, with **Route mail ↗**. That opens the mail on the mail handler's page, with buttons for **HIRO**, **HIPPO** and **HORSE** (HORSE only for two PDFs), and **Not relevant**. The chosen app gets the PDFs, and the card moves to Completed with who routed it.
- **Demo mode:** one-click login and the `demo_user` link from Horizon work as in the AI apps. Horizon's demo controls reach the mail handler too: **Pause** stops the fake mail, **New task now** may send a new mail, and **Reset demo** empties the mailbox.

`npm run demo:start` starts the mail handler with Horizon and the apps. It is the only way PDFs reach the apps: **New task now** on the board makes a new mail arrive, and **Reset demo** makes the starting mails arrive. To run it on its own:

```bash
cd ai-applications/mailhandler
uv run mailhandler        # http://localhost:8004 - settings: .env (created by npm run demo:setup)
uv run pytest             # 20 tests: every kind of mail, each rule, hand-over, needs routing, the page
```

## Run locally

You need [uv](https://docs.astral.sh/uv/). It installs the right Python (3.12 or newer) for each app.

1. **Create the API keys in Horizon:** log in as admin, open **Admin → AI applications**, and click **Regenerate API key** for HIRO, HIPPO and HORSE. Copy each key.
2. **Set up each app** (shown for HIRO; HIPPO and HORSE work the same way):
   ```bash
   cd ai-applications/hiro
   cp .env.example .env        # then set HORIZON_API_KEY and SESSION_SECRET
                               # (and ANTHROPIC_API_KEY to read with Claude)
   uv sync
   uv run hiro                 # http://localhost:8001
   ```
3. **Send it a mail:** run the mail handler too (`cd ai-applications/mailhandler && uv run mailhandler`). It receives a fake mail about every 30 seconds; you can also drop your own `.eml` mail with PDF attachments into `ai-applications/mailhandler/data/mailbox/new/`. Within a few seconds the task appears in Horizon. (A PDF dropped straight into the app's inbox is rejected: every PDF must come through the mailbox.)
4. **Click the card in Horizon** to open the result in HIRO, then press **Store**. The card moves to Completed.

Log in to the apps with the users in `APP_USERS`. The example file uses Horizon's demo accounts (`anna@horizon.demo` / `demo`), so Horizon shows who stored each result.

For Horizon to link to the apps, run Horizon with `DEMO_MODE=false`. In demo mode, Horizon's own fake AI apps create tasks too; that still works, but the board then mixes fake and real tasks.

## Settings

All settings are environment variables. Each app reads a `.env` file in its folder; real environment variables win.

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
| `DEMO_CONTROL_TOKEN` | — | Shared secret for Horizon's demo controls; the same value as in Horizon's `.env` |
| `MAIL_ONLY` | `true` | Accept only PDFs that came through the mailbox (with the mail handler's note) |

## Deploy

**Everything at once:** `make up` in the project root builds and starts Horizon, the three AI apps and the mail handler with Docker Compose; `make k8s-deploy` deploys them to Kubernetes. See the [main README](../README.md#run-everything-in-docker) and [`k8s/README.md`](../k8s/README.md). The rest of this section is about running one app on its own.

**Hand-over by HTTP:** with `INBOX_TOKEN` set, each app accepts PDFs at `POST /inbox` (multipart: `files` = the PDF(s), `note` = the mail note as JSON, header `Authorization: Bearer <INBOX_TOKEN>`). The mail handler uses it when `HIRO_INBOX`, `HIPPO_INBOX` or `HORSE_INBOX` is an `http(s)://…/inbox` address, and writes to the folder otherwise. If an app can't be reached, the mail stays *Running* and is tried again.


Each app has its own Docker image. Build from the `ai-applications` folder, because the image includes the shared code:

```bash
cd ai-applications
docker build -f hiro/Dockerfile -t horizon-hiro .
docker run -d -p 8001:8001 -v hiro-data:/data --env-file hiro/.env \
  -e PUBLIC_URL=https://hiro.example -e HORIZON_URL=https://horizon.example horizon-hiro
```

The same goes for `hippo/Dockerfile` (port 8002) and `horse/Dockerfile` (port 8003).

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
  hiro/   hiro/spec.py    invoice schema, prompt, summary   · Dockerfile · .env.example · tests/
  hippo/  hippo/spec.py   policy features
  horse/  horse/spec.py   policy comparison (two PDFs)
  mailhandler/            fake mail handler for development: sample mails → routing → the apps' inboxes
```

**Shared code and independent deploys:** a change in `shared/` reaches an app only when that app is rebuilt and redeployed. So the apps can run different versions; keep the Horizon API calls compatible.

## Tests

```bash
cd ai-applications/shared && uv run pytest     # core: inbox, outbox, Claude reader (fake client), login
cd ai-applications/hiro   && uv run pytest     # same for hippo and horse: summaries + full flow
```

The tests make no network calls and no Claude API calls. The Claude reader is tested with a fake client that checks what would be sent.

## Open points

- **Storing is a stand-in.** Store saves the result in the app's own database (`stored_results` table, see `Database.store` in `shared/aiapp_core/db.py`). Connect the real finance system, administrative tool, or policy system there.
- **Login is simple.** Users and passwords come from `APP_USERS`. For production, use the company's single sign-on (open question 3 in the integration plan).
- **Real Claude reading has not yet been run against real documents.** Tune the prompts in each `spec.py` on a set of real, anonymised PDFs before going live.

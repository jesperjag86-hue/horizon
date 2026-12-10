# Horizon – AI Task Board

## TL;DR

**Horizon** is one shared board where employees see and follow up on everything the company's AI applications produce. Every result an AI produces gets seen, handled, and never left behind.

- **The AI apps do the reading.** **HIRO** reads invoices, **HIPPO** reads insurance policies (UW lines), **HORSE** compares an old and a new policy, and **HARE** answers customers' coverage questions ("Am I covered if…?") with a draft reply that an employee checks and sends. Each picks up PDFs by itself and reports every task to Horizon.
- **Horizon shows the whole pipeline.** Every mail and every PDF has a card that moves along the columns: *Mailbox → Processing* (the mail handler) → *Staging → Running → Ready* (the AI app). Two columns need a person: *Failure* (a mail the handler couldn't route, or rejected) and *Overdue* (ready for more than 3 days).
- **People only validate.** Clicking a task opens it in the AI app that made it. There an employee checks the result and stores it, for example in the finance system or the administrative tool. Horizon then moves the task to **Completed**, with who did it and when.
- **Built to grow.** Each AI app runs and is deployed on its own, and talks to Horizon through a simple API: one call per step (*staged*, *running*, *ready*, *stored*). New AI apps join the same way.
- **The gain for the back-office.**
  - **Faster:** documents are read the moment they arrive, not when someone gets to them.
  - **Fewer staff hours:** sorting, forwarding, retyping and comparing are automated. Staff only validate, so the same volume needs fewer people.
  - **Higher throughput:** the AI apps work in parallel, around the clock, with no slowdown at month-end or renewal peaks.
  - **Lower latency:** from mail received to result stored, nothing waits for a person except the final check.
  - **Fewer manual errors:** no retyping. The AI flags what it's unsure about, and a person checks every result before it is stored.

  See [Why Horizon](#why-horizon-the-business-case) for how to measure it.
- **The mail handler** (the separate mailhandler project) reads the incoming mail, sorts it with Gemini and forwards it to the right AI app automatically. From email to result, everything runs by itself; a person is needed only to validate (and to route the rare mail the handler is unsure about). See [To do](#to-do) for what is left.

## Why Horizon: the business case

Horizon, the AI apps and the mail handler together turn back-office document work from manual handling into **checking**. People no longer sort mail, retype invoices or compare policies line by line; they validate what the AI prepared.

| Benefit | How |
|---|---|
| **Faster back-office** | PDFs are read the moment they arrive: seconds to minutes, not hours or days in someone's inbox. The board shows at once what is ready and what is late. |
| **Fewer staff hours per document** | Sorting, forwarding, retyping and comparing are done by the mail handler and the AI apps. Staff spend time only on validation, so the same volume needs fewer people, or the same people handle much more and move to higher-value work. |
| **Higher throughput** | The AI apps work in parallel, around the clock, and don't slow down at month-end or renewal peaks. Volume can grow without growing the team at the same rate. |
| **Lower latency** | The time from "mail received" to "result stored" drops, because no step waits for a person except the final check. The red 3-day rule makes sure nothing waits unnoticed. |
| **Fewer manual errors** | No retyping of amounts, dates or policy terms. The AI flags what it is unsure about ("Needs a manual check", "Needs an underwriter's check"), and every result is still checked by a person before it is stored. Every step is logged, with who stored what and when. |

**How to prove it.** Measure before and after rollout, per AI app:
- the time from mail received to result stored (latency)
- the documents handled per employee per day (throughput)
- the staff hours per document
- the share of results changed or rejected at validation (quality)
- the share of mails routed automatically

Horizon already records the timestamps needed (started, ready, completed, and by whom). The mail handler plan adds the routing numbers.

The board has one column per stage, following a PDF from the mail to the result:

```
 Mailbox → Processing → Staging → Running → Ready  │  Failure   Overdue
 (mail handler)         (AI app: queued, reading,   │  (needs a person)
                         result ready)              │
```

| Column | Status | What is happening |
|---|---|---|
| **Mailbox** | `RECEIVED` | A mail has arrived; the mail handler hasn't picked it up yet |
| **Processing** | `PROCESSING` | The mail handler reads the mail and chooses the AI app |
| **Staging** | `STAGED` | The PDF has reached the AI app and waits to be read |
| **Running** | `RUNNING` | The AI app is reading it |
| **Ready** | `READY` | The result is ready for an employee to check and store |
| **Failure** | `FAILED` | The mail handler couldn't decide which app (*needs routing*), or couldn't hand it over; a person routes it in Outlook |
| **Overdue** | `READY` for more than 3 days | Nobody has handled the result yet |

**Every task starts in the Mailbox** and its card moves from there. When the mail is routed, the AI app that gets the PDF takes the mail's card over, and it moves on to **Staging**, **Running** and **Ready**. A mail with several tasks (three invoices) gives its card to the first; the others get cards of their own. The mail handler works on **one mail at a time**: the next mail waits in the Mailbox until the one before it has left Processing. Each card shows how long it has been in its column, and its **task id**, a short code like `#by6f` that stays with the card the whole way. To find a task again, type its id (or part of a file name) in the search box on the board, or open `http://localhost:3000/t/by6f`.

Results are checked and stored in the AI app that made them, not in Horizon. Clicking a ready task opens that AI app's result page; a mail card opens Horizon's task page with the reason. When the employee stores the result in the app, the task moves to the **Completed** tab, with who did it and when. A task the AI app is still working on opens Horizon's own task page. The board refreshes every 10 seconds, follows the system's light or dark mode, and can be filtered by app.

| Part | Where | Status |
|---|---|---|
| Horizon (the board) | this folder | ✅ built |
| HARE (customer questions) | the separate hare project (`HARE_PROJECT_DIR`) | ✅ built (its own pipeline) |
| HORSE (old vs new policy) | the separate horse project (`HORSE_PROJECT_DIR`) | ✅ built (its own pipeline) |
| HIRO (invoices) | the separate hiro project (`HIRO_PROJECT_DIR`) | ✅ built (its own pipeline) |
| HIPPO (policies) | the separate hippo project (`HIPPO_PROJECT_DIR`) | ✅ built (its own pipeline) |
| Integration plan for the AI app teams | [`docs/plans/ai-app-integration-plan.md`](docs/plans/ai-app-integration-plan.md) | ✅ written |
| Mail handler: mail router (Outlook-style mailbox, Gemini classification, hand-over to the apps, cards in Horizon) | the separate mailhandler project (`MAILHANDLER_PROJECT_DIR`), see [the mail handler](#the-mail-handler) | ✅ built |
| Mail handler: a live Microsoft 365 mailbox, one-click routing page, virus scan | [`docs/plans/mail-handler-plan.md`](docs/plans/mail-handler-plan.md) | 📝 to do |

## To do

**Mail handler: email in, results out, people only validate.** The mail router (the mailhandler project) already reads a mailbox of `.eml` files, sorts each mail with Gemini (or keyword rules), and hands it to the app's inbox. When it's unsure, it never guesses: the mail's card goes to **Failure** and a person routes it. Still to do:
1. read the real shared mailboxes (for example `invoices@` and `policies@`) through Microsoft Graph
2. a page where a person picks the app with one click, instead of forwarding in Outlook
3. a virus scan before the hand-over

The result: **humans are needed only in the validation step.** The full plan, with routing rules, safety, the step-by-step to-do list and open questions, is in [`docs/plans/mail-handler-plan.md`](docs/plans/mail-handler-plan.md).

## How to run

Everything runs in Docker. You need **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** and **`make`** (already on macOS and Linux), nothing else: no Node, npm, Python or uv. Every command goes through the [`Makefile`](Makefile); `make help` lists them all.

```bash
make up       # start everything with the production images
make dev      # start everything for development: your code is mounted in, changes reload by themselves
make down     # stop everything (data is kept)
```

Then open **http://localhost:3000** and log in with the admin account (`SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` in `deploy/docker/.env`; `make up` prints them). Both start Horizon, HIRO (from the hiro project), HIPPO, HORSE and HARE (each from its own project) and the mail handler (from the mailhandler project), and print the addresses and the admin login when everything is healthy:

| Service | Address |
|---|---|
| Horizon | http://localhost:3000 |
| HIRO, HIPPO, HORSE | http://localhost:8001, 8002, 8003 |
| HARE (customer questions) | http://localhost:8005 |
| Mail handler (no page) | drop `.eml` files into `<mailhandler project>/data/mailbox/Inbox`; `make logs s=mailhandler` |

**All commands:**

| Command | What it does |
|---|---|
| `make up` | Start everything with the production images |
| `make dev` | Start everything for development (Horizon: `next dev`; apps: `uvicorn --reload`) |
| `make down` | Stop everything; the data is kept |
| `make logs` | Follow the logs (`make logs s=hippo-runs` for one service) |
| `make ps` | Containers and their health |
| `make shell s=horizon` | A shell inside a running container |
| `make reset` | Stop everything and **delete all data** (asks first) |
| `make test` | All tests: Horizon (`make test-horizon`) and Python (`make test-python`) |
| `make typecheck` | Type-check Horizon |
| `make migration name=add_x` | Create a database migration after changing `dashboard/prisma/schema.prisma` (applied by the next `make up` / `make dev`) |
| `make studio` | Browse Horizon's database at http://localhost:5555 |
| `make db` | A SQL shell on the database as the admin: every schema (try `\dn`, then `\dt hiro.*`) |
| `make hiro-db` … `make horse-db` | A SQL shell as that app's login, in its own schema (try `SELECT * FROM run_results;`) |
| `make clean-old-dbs` | Delete the apps' old separate databases, once their data is in the one database (asks first) |
| `make images` | Build the production images |

`make up` and `make dev` use the same data, so you can switch between them. `make test` and the other development commands run in throwaway containers; they work whether or not the services are running.

**Admin:** log in as the admin to create and deactivate employee accounts on the **Admin** page.

**Settings** are in `deploy/docker/.env`. The first `make up` or `make dev` creates it with fresh secrets, an admin password, the tokens and an API key per app; it is not in git. The database's admin, Horizon's and the reporting login's passwords are in it (`POSTGRES_PASSWORD`, `HORIZON_DB_PASSWORD`, `REPORTING_DB_PASSWORD`); each AI app's login password (`<APP>_DB_PASSWORD`) is in that app's own `deploy/docker/.env` (for example `../hippo/deploy/docker/.env`), and `make up` creates it there if it is empty. See [The database](#the-database). To change a setting, edit it and run `make up` (or `make dev`) again. For example:
- **Login** needs an email and a password (`LOGIN_REQUIRED=true`, the default). `LOGIN_REQUIRED=false` turns on demo mode: one-click logins and the demo controls (see [Demo mode](#demo-mode)); **never in production:** anyone could log in without a password. (`make up` passes it to the containers as `DEMO_MODE`, the other way round.)
- **Test data** (`TEST_DATA=true`, the default) shows a **"TEST DATA · not production"** banner on every page, and the browser tab says "TEST DATA". Set `TEST_DATA=false` only on a Horizon that receives real mail.
- **Getting work onto the board** without demo mode: put `.eml` files in the mailhandler project's `data/mailbox/Inbox` (for example the sample mails in its `data/demo_mails`).

**How the containers fit together:**

| Container | Production image runs | Data volume |
|---|---|---|
| `postgres` | the one database for Horizon and the AI apps (see [The database](#the-database)) | `postgres-data` |
| `postgres-init` | once, on every start: the schemas and logins, then exits | |
| `horizon-migrate` | once, before Horizon: `prisma migrate deploy` + first-start data (admin, demo accounts, the apps' API keys) | |
| `horizon` | `node server.js` (Next.js standalone) | |
| `hiro-migrate`, `hiro-runs`, `hiro-pipeline` | HIRO, from the separate hiro project (see below): its migrate step (once, before the service), the service with its web page, the pipeline; tables in the schema `hiro` | `hiro-documents` (its PDFs or mails) |
| `hippo-migrate`, `hippo-runs`, `hippo-pipeline` | HIPPO, from the separate hippo project (see below): its migrate step (once, before the service), the service with its web page, the pipeline; tables in the schema `hippo` | `hippo-documents` (its PDFs or mails) |
| `hare-migrate`, `hare-runs`, `hare-pipeline` | HARE, from the separate hare project (see below): its migrate step (once, before the service), the service with its web page, the pipeline; tables in the schema `hare` | `hare-documents` (its PDFs or mails) |
| `horse-migrate`, `horse-runs`, `horse-pipeline` | HORSE, from the separate horse project (see below): its migrate step (once, before the service), the service with its web page, the pipeline; tables in the schema `horse` | `horse-documents` (its PDFs or mails) |
| `mailhandler` | the mail router, from the separate mailhandler project (`MAILHANDLER_PROJECT_DIR`, default `../mailhandler`); keys such as `MISTRAL_API_KEY` from that project's `.env` | the project's `data/` folder (mounted; the mailbox) |

- **Hand-over over HTTP:** the mail handler sends each PDF, with its mail note, to the app's `POST /inbox`, protected by `INBOX_TOKEN`. No volumes are shared between containers. Mails reach the mail handler as `.eml` files in its project's `data/mailbox/Inbox`.
- **Non-root:** every production container runs as a normal user. `/health` (apps) and `/api/health` (Horizon) are the health checks.
- **Addresses:** inside Docker the containers use service names (`http://horizon:3000`); the links you click use `localhost`.
- **Files:** [`dashboard/Dockerfile`](dashboard/Dockerfile) builds Horizon's images (runtime, migrate, dev), each AI app's own project builds its images; [`deploy/docker/docker-compose.yml`](deploy/docker/docker-compose.yml) ties them together and [`deploy/docker/docker-compose.dev.yml`](deploy/docker/docker-compose.dev.yml) adds the development setup.

**Troubleshooting:**
- **A port is in use:** `make up`/`make dev` names the program on 3000, 8001–8003 or 8005; stop it and try again.
- **Something is stuck:** `make logs`, or `make down` then `make dev`.
- **Start over with empty data:** `make reset`.

## The database

Horizon and the AI apps share **one PostgreSQL database**, `horizon` (the `postgres` container; on
Azure one Azure Database for PostgreSQL server). Each app has its own **schema** in it, a folder for
its tables, and its own login that owns only that schema:

```
database "horizon"     (make db; or a SQL client on localhost:5433, database horizon)
  schema horizon       Task, TaskEvent, User, AiApp: Horizon's board        login: horizon
  schema hiro          runs, reads, documents, outbox, corrections, …       login: hiro
  schema hippo         runs, reads, documents, outbox, corrections, …       login: hippo
  schema hare          runs, reads, documents, outbox, corrections, …       login: hare
  schema horse         runs, reads, documents, outbox, corrections, …       login: horse
  schema horizon_test  Horizon's tests (emptied at every test run)          login: horizon
database "horizon_shadow"   scratch space for make migration               login: horizon
```

- **Finding a table:** the schema is the app. `make db`, then `\dn` lists the schemas and
  `\dt hiro.*` HIRO's tables; every app has a view `run_results` with one row per read
  (`SELECT * FROM hippo.run_results`).
- **Logins:** each app's login can create and change tables only in its own schema and starts
  there, so the apps' code says `runs` and gets `hiro.runs`; it cannot see another app's
  schema. `reporting` (password `REPORTING_DB_PASSWORD`) may read every schema, and change nothing:
  for dashboards and exports, for example
  `SELECT t."shortId", r.* FROM horizon."Task" t JOIN hiro.run_results r ON r.run_id = t."externalId"`.
- **Between apps:** the apps exchange data through their APIs (HIRO asks HIPPO
  `GET /api/records`; Horizon asks each app `/api/runs/<id>/flow`), never by reading each
  other's tables: the APIs apply each app's corrections and rules.
- **Setup:** `postgres-init` (`deploy/docker/postgres/init.sh`) runs on every `make up` and creates
  the schemas and logins that are missing, and sets their passwords; it never drops anything.
- **Before the one database** each app had its own database (volumes `horizon_<app>-db-data`).
  `make up` moved their data into the schemas once (`deploy/docker/postgres/move-data.sh`,
  with a full backup first in `deploy/docker/backups/`, which is not in git); `make clean-old-dbs`
  deletes the old volumes once you have checked. Horizon's board, then in SQLite, started empty.
- **Changing an app's tables:** each app's `backend/database/alembic/versions/` holds its revisions
  (Alembic); `<app>-migrate` runs them before the service starts (`python -m database upgrade`), and
  the service refuses to start on an older database. Horizon's own tables: Prisma migrations.
- **The documents** (PDFs, question mails) are not in the database: each app keeps them in its volume
  `<app>-documents` (`DOCUMENTS_URL=file:///data/documents`; on Azure, Blob Storage), and its
  `documents` table has their SHA-256 and location. `DOCUMENT_RETENTION_DAYS` (0: forever) removes
  a stored run's document after that many days; the run and its reads stay.

## The AI applications

Horizon holds no AI app code. HIRO, HIPPO, HORSE and HARE are separate projects next to it (below), all built the same way: a stateless pipeline with its settings in `hyperparams.py`, a run service with its own PostgreSQL database, and a web page. Each is deployed separately from the others and from Horizon. Each one:
- takes its files from the mail handler (`POST /inbox`, see [the mail handler](#the-mail-handler))
- reads them with its pipeline, with a language model, in demo mode too
- reports each task to Horizon
- lets employees check and store the result, which moves the task to Completed in Horizon

**HIRO is the separate hiro project.** Horizon holds no HIRO code: HIRO reads, keeps and shows its own results, and Horizon only gets each result's card (status, one line of text, link). The hiro project is found at `HIRO_PROJECT_DIR` in `deploy/docker/.env` (default: `../hiro`, next to this folder); `make up` and `make dev` build its images and start three containers:
- **`hiro-migrate`:** once, before `hiro-runs`: brings HIRO's tables to the latest revision (Alembic), moves documents still in the database to the volume `hiro-documents`, and applies `DOCUMENT_RETENTION_DAYS`.
- **`hiro-runs`:** takes invoice PDFs from the mail handler (`POST /inbox`, like the other apps), reads each with the pipeline and reports it to Horizon. It keeps everything in the schema **`hiro`** of [the database](#the-database): every PDF, every run and every read with its result and settings, never overwritten. Query it with `make hiro-db`, or `make db` for every schema; the hiro project's README has the tables and example queries.
- **`hiro-pipeline`:** reads one PDF with the project's own settings (`hyperparams.py`), **in demo mode too**: HIRO has no dummy reader. Its keys (`LLAMA_CLOUD_API_KEY`, `GROQ_API_KEY`) are read from the hiro project's own `.env`; without them every invoice ends as "Could not read the PDF … Needs a manual check".
- The web page at http://localhost:8001 is served by `hiro-runs` itself, which also forwards the page's pipeline calls (no nginx).

**HIPPO is the separate hippo project**, built the same way as HIRO (`HIPPO_PROJECT_DIR`, default `../hippo`): `hippo-runs` (takes policy PDFs from the mail handler, reports to Horizon, and answers HIRO's policy lookups), its tables in the schema `hippo` (`make hippo-db`), `hippo-pipeline` (reads one policy with the project's `hyperparams.py`, in demo mode too; keys from the hippo project's own `.env`), with its page at http://localhost:8002 served by `hippo-runs`. HIRO checks each premium invoice line against the policies HIPPO stored (`HIPPO_URL=http://hippo-runs:8002`). The hippo project's README has the details.

**HARE is the separate hare project**, built the same way (`HARE_PROJECT_DIR`, default `../hare`): `hare-runs` (takes question mails from the mail handler as plain text and reports to Horizon), its tables in the schema `hare` (`make hare-db`), `hare-pipeline` (answers one question with the project's `hyperparams.py`, in demo mode too: it finds the customer's policy by the sender's address, says whether it is covered, cites the clauses and drafts a reply; keys from the hare project's own `.env`), with its page at http://localhost:8005 served by `hare-runs` (where the employee edits the reply and presses **Send the reply**). The hare project's README has the details.

**HORSE is the separate horse project**, built the same way (`HORSE_PROJECT_DIR`, default `../horse`): `horse-runs` (takes a renewal's two PDFs from the mail handler, old first, as one task, and reports to Horizon), its tables in the schema `horse` (`make horse-db`), `horse-pipeline` (compares the pair with the project's `hyperparams.py`, in demo mode too: every change in cover, sums insured, deductibles, premium and exclusions, most important first; keys, `GROQ_API_KEY`, from the horse project's own `.env`), with its page at http://localhost:8003 served by `horse-runs` (where the underwriter corrects and stores the comparison). The horse project's README has the details.

**One PDF, one run, one link.** Every PDF is its own run, also when one mail brings several, and its card links to `http://localhost:8001/runs/<run id>`. That page shows that one invoice (the values, the pipeline's problems and steps, the PDF, the mail it came from), with **Store the result** (the card moves to Completed) and **Read again** (with the settings in `hyperparams.py` now). There is no login on HIRO's page. Changes to the hiro project take effect with the next `make up` or `make dev`; its tests run there (`make test`).

## The mail handler

The mail handler is the separate **mailhandler** project (`MAILHANDLER_PROJECT_DIR` in `deploy/docker/.env`; default `../mailhandler`, next to Horizon). Its mail router reads Outlook-style `.eml` files from the project's `data/mailbox/Inbox`, sorts each mail with a language model (or its keyword rules without a key), and hands it to the right app's `POST /inbox`, protected by `INBOX_TOKEN`:

| Topic | Goes to | What is sent |
|---|---|---|
| Invoice | HIRO (`hiro-runs:8001`) | each PDF as its own task |
| New policy | HIPPO (`hippo-runs:8002`) | each PDF as its own task |
| Compare policy | HORSE (`horse-runs:8003`) | exactly two PDFs as one task, old first |
| Q&A | HARE (`hare-runs:8005`) | the mail itself as a `.txt` file |
| Other | a person | nothing; the card goes to **Failure** |

The hand-over is multipart: `files` (the PDFs or the mail) and `note` (the mail as JSON, with `mail_id`), header `Authorization: Bearer <INBOX_TOKEN>`. The mail handler checks every target app's `/health` first; if one can't be reached, nothing is sent and the mail stays in its Inbox, flagged `Failed`, until a person clears the flag. Every mail gets a card `mail-<id>` in Horizon (**Mailbox**, then **Processing**); the app that gets the files takes the card over. Routed mails are filed in `data/mailbox/Inbox/Processed/<Topic>`. The mailhandler project's README has the details and the settings (`hyperparams.py`).

`make up` and `make dev` build and start it with Horizon and the apps. It is the only way files reach the apps: drop `.eml` files into the project's `data/mailbox/Inbox` and it routes them within `MAIL_POLL_SECONDS`. In demo mode it answers Horizon's demo controls: **Reset demo** empties the mailbox and puts the mails in the project's `data/demo_mails` back in the Inbox, **New task now** adds one of them, and **Pause** stops it picking up mail.

## Demo mode

Demo mode uses **the same flow as production, with dummy data**. **Every PDF comes through the mailbox:**
1. The mail handler (the mailhandler project) picks up each `.eml` file in its Inbox and routes it to the right AI app. **Reset demo** fills the Inbox with the demo mails.
2. HIRO, HIPPO, HORSE and HARE read invoices, policies, renewal pairs and questions with their own pipelines, as in production (each needs its API key in its project's `.env`).
3. The app reports the task to Horizon through the normal API, including the mail it came from.

The AI apps accept no PDF that didn't come through the mailbox.

Clicking a ready task opens the real AI app, and **Store** there moves the task to Completed in Horizon.

Horizon adds the demo conveniences:
- **Log in as demo user** buttons on the login page (Anna Jensen, Peter Holm, Admin). The AI apps have one-click login too.
- **Demo controls** bar:
  - **Pause AI apps** pauses the AI apps and the mail handler.
  - **New task now** puts one of the demo mails in the mail handler's Inbox, as a new mail.
  - **Reset demo** empties Horizon, the AI apps and the mailbox, and then the demo mails arrive again.
  - **Fast-forward 1 day** only changes dates in Horizon.
  - The bar shows whether each AI app is reachable: green when running, amber when paused, red when it can't be reached.
- The board refreshes every 2 seconds, and a message pops up when an app starts, finishes or stores a task.

**Start it** with `make up` or `make dev`, log in with one click, and press **Reset demo**. The **17 demo mails** (in `<mailhandler project>/data/demo_mails`: 6 invoices for HIRO, real invoice PDFs from the hiro project including 3 insurance premium invoices that HIRO checks against its premium index and against HIPPO's policies; 3 mails with the 20 policy schedules behind those premium invoices for HIPPO, made by the hippo project's `make demo-mails`; 4 renewals for HORSE; 4 customer questions for HARE) arrive in the mail handler's Inbox **one by one**, every 2 seconds (`MAIL_ARRIVAL_SECONDS`), and each card starts in **Mailbox**. That is faster than the mail handler keeps up with, on purpose: it takes one mail at a time, at least 2 seconds in **Mailbox** (`MAIL_PICKUP_SECONDS`) and 3 in **Processing** (`MAIL_PROCESSING_SECONDS`), so mails pile up in the Mailbox. Then each moves on to its app. Each AI app reads one task at a time (`READ_WORKERS=1`), so tasks pile up in **Staging**, then everything ends in **Ready**. To show other mails, change the `.eml` files in `demo_mails`. To see tasks become overdue, use **Fast-forward 1 day** a few times.

Demo mode is off by default. Switch it on with `LOGIN_REQUIRED=false` in `deploy/docker/.env`, for Horizon and all the apps at once; they share `DEMO_CONTROL_TOKEN` for the demo controls. It is separate from the test data banner (`TEST_DATA`), which stays on either way until Horizon receives real mail.

Things to know:
- **Reset demo** deletes **all** tasks in Horizon, all data in the AI apps and the mail handler's mailbox, then the demo mails arrive again. The files in `demo_mails` are never changed.
- **Fast-forward 1 day** really changes the tasks' dates in Horizon's database.
- **With demo mode off** (`LOGIN_REQUIRED=true`, the default) everyone logs in with a password, there are no demo controls, and the AI apps work as in production: mails reach them only through the mail handler's Inbox. HIPPO then answers HIRO's policy lookups only with the policies an employee actually stored.
- **Never use demo mode in production.** Anyone could log in without a password.

## Connecting an AI app

The exact rules for every request and answer are in [`contracts/tasks.openapi.yaml`](contracts/tasks.openapi.yaml): the board and every app are tested against it ([contracts](contracts/README.md)).

The full integration plan for HIRO, HIPPO and HORSE, with what each app sends, how to write a good result, error handling and the rollout checklist, is in **[docs/plans/ai-app-integration-plan.md](docs/plans/ai-app-integration-plan.md)**.

Each app sends its own API key: `Authorization: Bearer <key>`. The key decides which app (HIRO/HIPPO/HORSE) the task belongs to. `externalId` is the app's own job id.

**1. The PDF has arrived: create the task (Staging)**
```bash
curl -X POST http://localhost:3000/api/v1/tasks \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"externalId":"job-123","title":"nordlys_office_invoice_4471.pdf","description":"Read supplier, amount and due date.","status":"STAGED"}'
```

**2. Reading starts (Running)**
```bash
curl -X PATCH http://localhost:3000/api/v1/tasks/job-123 \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" -d '{"status":"RUNNING"}'
```

**3. Job finishes: mark it ready (Ready)**
```bash
curl -X PATCH http://localhost:3000/api/v1/tasks/job-123 \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","result":"Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve.","resultUrl":"https://hiro.internal/results/123"}'
```

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/tasks` | Create a task (`status` = `RUNNING` by default; an AI app sends `STAGED`, the mail handler `RECEIVED`). Re-posting the same `externalId` updates the task instead of making a duplicate. |
| `PATCH` | `/api/v1/tasks/{externalId}` | Update `status`, `title`, `description`, `result` or `resultUrl`; `"status":"DONE"` (+ `completedBy`) when the result is stored |
| `GET` | `/api/v1/tasks/{externalId}` | Read one task. `status: "DONE"` means an employee has completed it. |
| `GET` | `/api/v1/tasks` | List the app's open tasks |

Fields:
- `externalId`: the app's own job id (required on create)
- `title`: the name of the file the AI app processes (required on create). HORSE sends both files, for example `old.pdf vs new.pdf`.
- `description`: what the AI app is asked to do. Shown while the task is running.
- `result`: what the AI app found. Send it together with `"status":"READY"`.
- `resultUrl`: a link to the full AI output
- `status`: `RECEIVED`, `PROCESSING` (mail handler), `STAGED`, `RUNNING`, `READY` (AI app), `FAILED` (mail handler), `DONE` (update only)
- `shortId` (in every response): the task's id on the board, like `by6f`. Horizon creates it; the app can show it to employees so they can find the task in Horizon.
- `mailTask` (create only): the mail handler's task for the mail the PDF came from (`mail-<id>`, from the mail note). The new task takes over that card, so it keeps its place from the Mailbox on.

**The result is only shown when the task is done.** While a task is `STAGED` or `RUNNING`, its card shows just the AI app and the file name; nobody knows the result yet. When the app sets `READY`, the card shows the `result`, and the task page shows it in the **Result** section. The `description` is shown on the task page.
Responses: `401` bad key, `400` invalid body, `404` unknown task, `409` task already completed (or `DONE` sent while the AI app is still working on it).

When the employee has stored the result in the AI app, the app sends `PATCH /api/v1/tasks/{externalId}` with `{"status":"DONE","completedBy":"<employee email or name>"}`, and the task moves to Completed. See the integration plan for the full flow.

The 3-day clock starts when the task first becomes `READY`. Updating the task again does not reset it.

## Tests

```bash
make test
```
Horizon's tests use the database's throwaway schema `horizon_test` (emptied at every run; `make test` starts the database first). They cover the stage rules (including the exact 3-day boundary), the API's pipeline, demo mode, the production check (`HORIZON_ENV`) and the board's side of the [contracts](contracts/README.md). The AI apps' and the mail handler's tests are in their own projects (`make test` there).

## Production notes
- **`HORIZON_ENV=prod`:** Horizon, every app and the mail handler refuse to start with a setting meant for tests: `LOGIN_REQUIRED=false`, `DEMO_CONTROLS=true`, `TEST_DATA=true`, a SQLite database, the mail handler's local folder of test mails, or an outside service that sees the documents (an LLM provider, LlamaParse) that is not in `APPROVED_SERVICES`. The reason is in the container's log.
- `APPROVED_SERVICES` names the outside services with an agreement for customer data (never a free tier); services on our own machines (`rules`, `pymupdf`, `keywords`, `ollama`) are always allowed.
- `AUTH_SECRET` must be a long random value: `openssl rand -base64 32`.
- Set `AUTH_TRUST_HOST=true`, or set `AUTH_URL` to the public URL.
- The database: one Azure Database for PostgreSQL server with the database `horizon`; run `deploy/docker/postgres/init.sh` against it once (with `PGHOST`, `PGUSER`, `PGPASSWORD` and the logins' passwords set) and point each `DATABASE_URL` at it. Back it up as one.

## Project layout
```
README.md, Makefile              start here; every command is a make target (make help)
dashboard/                       Horizon, the board (Next.js)
  app/page.tsx                   board (pipeline columns, Failure, Overdue; Completed tab)
  app/tasks/[id]/page.tsx        task page (task, process, result)
  app/login/, app/admin/         login form; users + API keys (admins only)
  app/api/v1/tasks/              REST API for the AI apps
  app/api/health/                health check
  lib/board.ts, stage.ts         the board's rules: stages, columns, labels, sorting, time texts
  components/                    task card, header, demo bar, shared styles (ui.tsx)
  lib/demoMode.ts, demoServer.ts demo mode; passes the demo controls on to the AI apps
  lib/testData.ts                the TEST DATA banner (TEST_DATA)
  lib/production.ts, instrumentation.ts   HORIZON_ENV=prod refuses settings meant for tests
  lib/apiKey.ts                  API key generation / hashing / lookup
  auth.ts, middleware.ts         Auth.js (email + password); every page needs login, except /login and the API
  prisma/                        schema.prisma; changes as migrations in prisma/migrations/
  scripts/                       bootstrap.ts (admin, demo accounts, API keys), migrate.sh
  tests/                         Vitest
  Dockerfile                     images: runtime, migrate, dev
deploy/
  docker/                        Docker Compose (make up / make dev), .env with the secrets, stack.sh
contracts/                       the APIs between the parts (OpenAPI), tested on both sides
docs/plans/                      plans: AI app integration, mail handler, maintainability
SUPER_PLAN.md                    the plan for the whole system: structure, maintenance, Azure
```

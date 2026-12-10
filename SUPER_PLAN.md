# Super plan: one maintainable Horizon, deployed on Azure

Status, 2026-12-09: a proposal; four parts are done, without the monorepo (each project stays its own repository):

- **Contracts (4.2):** `contracts/` with the three OpenAPI files, tested on both sides (the board, every app, the mail handler).
- **Two containers per app (4.3):** the service serves the page (`service/web.py`); nginx is gone.
- **Data (5.1, 5.2):** Alembic in every app (baseline + documents outside the database), a `<app>-migrate` step before the service, documents in a volume (Blob Storage on Azure), and `DOCUMENT_RETENTION_DAYS`.
- **The safety switches (6.3):** `HORIZON_ENV=prod` refuses test-only settings in the board, every app and the mail handler (`APPROVED_SERVICES`).

The rest is still a proposal.
Scope: Horizon (the board), the mail handler, the four AI apps (HIRO, HIPPO, HARE, HORSE) and
the five planned apps (HAVEN, HERMES, HAWK, HOUND, HERALD).

The plan has three goals:

1. **Better maintenance:** write a fix once, not four times. Change a contract in one place and
   see at once what breaks.
2. **A folder structure that explains itself:** a new developer finds any table, check, step
   or setting in a few seconds.
3. **A deployment on Azure:** secure, repeatable and affordable, separating test data from
   production data.

---

## 1. Where we are today

### 1.1 The parts

| Part | Repository | What it is | Size |
|---|---|---|---|
| Horizon | `horizon` | Next.js 15 + Prisma 6 board, NextAuth 5 login; owns the database server and the full compose stack | ~2,400 lines TS |
| Mail handler | `mailhandler` | Python. Reads `.eml` files from a folder, classifies with Mistral, hands PDFs to the apps | ~2,700 lines Py |
| HIRO | `hiro` | Invoices: pipeline + service + React page | 2,200 pipeline, 2,700 service, 3,400 frontend |
| HIPPO | `hippo` | Policies | 2,000 pipeline, service, 1,700 frontend |
| HARE | `hare` | Coverage questions | 2,100 pipeline, service, 1,700 frontend |
| HORSE | `horse` | Old vs new policy comparisons | 2,200 pipeline, service, 1,600 frontend |
| 5 planned apps | folders only | `PLAN.md` each | — |

Locally the stack is **15 containers**:

- `postgres` and `postgres-init`;
- `horizon-migrate` and `horizon`;
- three per app: `<app>-runs`, `<app>-pipeline`, `<app>-web`;
- `mailhandler`.

Everything is started by `horizon/deploy/docker/stack.sh` from sibling folders (`HIRO_PROJECT_DIR=../../../hiro`, ...).

### 1.2 What is already good (keep it)

- **One PostgreSQL database with one schema per app,** a login per app, and a read-only `reporting` login.
- **The same layout in every app:** root `hyperparams.py` and, in `backend/`, the folders `pipeline/`, `service/`, `integrations/`, `<domain>/`, `database/` and `tests/`.
- **The pipeline is stateless and read-only;** only the service writes.
- **An outbox to Horizon:** updates survive Horizon being down.
- **"Show the flow":** per-task events, with timestamps in milliseconds.
- **Clear safety flags:** `LOGIN_REQUIRED`, `DEMO_CONTROLS` and `TEST_DATA`.
- **Good test coverage:** 198, 75, 33 and 27 Python tests across the apps, 62 Horizon tests, and web tests.

### 1.3 What hurts

1. **The same code is copied four times and has started to drift.** Measured on 2026-12-09:

   | File | Versions across the 4 apps |
   |---|---|
   | `pipeline/cache.py`, `pipeline/params_tracking.py`, `service/multipart.py`, `service/flow.py`, `database/connection.py`, `database/outbox.py` | 1 (identical copies) |
   | `pipeline/hashing.py`, `pipeline/runtime.py` | 2 |
   | `pipeline/llm.py` | 3 |
   | `pipeline/cached.py`, `runner.py`, `app.py`, `server.py`, `graph_image.py`, `integrations/horizon.py`, `service/worker.py`, `service/settings.py`, `database/migrations.py` | 4 (every app different) |

   A fix to the outbox, the LLM providers or the Horizon client has to be made, tested and pushed four times today, and nine times once the planned apps exist. The last folder rename touched five repositories.

2. **Six repositories that only work together.**
   - Horizon's compose builds the other five from sibling folders.
   - A change to the task API (`/api/v1/tasks`) has no single place where both sides are tested.
   - There is no CI anywhere: no `.github/workflows` in any repository.

3. **The contracts between the parts are implicit.** They live in prose and code on both sides, never in a schema:
   - the task API (statuses `RECEIVED → PROCESSING → STAGED → RUNNING → READY → DONE`, `mailTask`, `externalId`);
   - the inbox contract (`POST /inbox`, `INBOX_TOKEN`, multipart form);
   - the flow (`/api/runs/<id>/flow`).

4. **Migrations are hand-written in every app** (`database/migrations.py`, four versions), with a home-made `schema_version` table. Horizon uses Prisma. Two systems, five copies.

5. **Three containers per app.** The `<app>-web` container is nginx serving static files; the service could serve them. With nine apps that is 27 containers.

6. **Local-only parts that cannot go to production as they are:**
   - **The mail handler reads `.eml` files from a folder.** Production needs the real Outlook mailbox.
   - **The PDFs are stored as `LargeBinary` rows** in each app's `documents` table. The database grows with every attachment, and so do its backups.
   - **The pipeline cache is on local disk.**
   - **Secrets are in `.env` files spread across six folders,** generated by `stack.sh`.
   - **Login is email + password** stored in Horizon. Howden employees already have Microsoft accounts.

7. **Customer data goes to free LLM tiers** (Groq, Gemini free, Mistral). Free tiers may keep or train on inputs and have no EU data-residency promise. This is fine for test data and not acceptable for real policyholder data.

---

## 2. Principles for the target

1. **One repository, many deployables.** Code that changes together lives together. Each app still builds its own containers and can still be deployed on its own.
2. **Shared code lives in one library;** apps contain only what makes them different: steps, hyperparameters, domain rules, extra tables and pages.
3. **Contracts are files.** Every API between parts has an OpenAPI schema in the repo, and both sides are tested against it.
4. **Each app owns its schema;** nothing reads another app's tables directly. Apps talk through APIs; analytics reads through `reporting` and dbt.
5. **Stateless containers.** State lives in PostgreSQL, Blob Storage or Key Vault, never on a container's disk.
6. **Same images everywhere.** Local, test and production run the same image; only configuration differs.
7. **Infrastructure as code.** Nothing in Azure is clicked together by hand.
8. **Production data never touches demo features or free-tier LLMs.** This is enforced by configuration that fails to start, not by convention.

---

## 3. Repository strategy

### 3.1 Recommendation: one monorepo, `horizon`

| | Monorepo (recommended) | Keep 6+ repos, publish a shared package |
|---|---|---|
| A fix to the outbox | 1 PR, all apps tested in it | Fix the package, release, then bump 4–9 repos |
| A change to the task API | Horizon and every client change and are tested in 1 PR | Coordinated releases; easy to break one app unnoticed |
| CI | One workflow, runs only what changed | One per repo, plus a package feed (Azure Artifacts) |
| Local start | `make up` in one clone | Six clones in the right sibling folders |
| Access control per app | Coarser (CODEOWNERS per folder) | Per repository |
| History | Kept (imported with `git filter-repo`) | Kept |

Teams of this size (one to a few developers, parts that only run together) gain far more from atomic changes than they lose in per-repo access control. The existing repositories are archived (read-only) with a README pointing to the new location.

**How to import without losing history**, for each of hiro, hippo, hare, horse and mailhandler:

```bash
git clone https://github.com/jesperjag86-hue/hiro hiro-import
cd hiro-import && git filter-repo --to-subdirectory-filter apps/hiro
cd ../horizon && git remote add hiro ../hiro-import && git fetch hiro
git merge --allow-unrelated-histories hiro/main -m "Import HIRO with its history"
```

`git log --follow apps/hiro/backend/invoices/review.py` still shows every old commit.

### 3.2 Target folder structure

```
horizon/                                   the monorepo
├── README.md                              what Horizon is, how to start, where things are
├── SUPER_PLAN.md                          this plan
├── Makefile                               make up | test | lint | new-app NAME=x | ...
├── pyproject.toml                         uv workspace: every Python package below is a member
├── uv.lock                                one lock file: same library versions everywhere
├── package.json                           npm workspaces: board/, apps/*/frontend, packages/ui
├── .github/
│   ├── workflows/                         ci.yml, deploy.yml, codeql.yml (section 9)
│   ├── CODEOWNERS
│   └── dependabot.yml
│
├── board/                                 was dashboard/: the Next.js board (Horizon itself)
│   ├── app/  components/  lib/  prisma/  tests/
│   └── Dockerfile
│
├── mail/                                  was the mailhandler repo (package mail_router)
│   ├── mail_router/
│   │   ├── sources/                       local_folder.py (dev), graph.py (Outlook, section 7)
│   │   ├── classifiers/                   keywords, mistral, llm (provider from horizon_kit)
│   │   └── ...
│   ├── tests/
│   └── Dockerfile
│
├── apps/                                  one folder per AI app, all the same shape
│   ├── hiro/
│   │   ├── hyperparams.py                 the app's tunable numbers (as now)
│   │   ├── app.toml                       name, schema, domain folder, ports, mail topic (section 4.4)
│   │   ├── backend/
│   │   │   ├── pipeline/
│   │   │   │   ├── graph.py               which steps, in which order
│   │   │   │   └── nodes/                 the steps: parse, lines, amounts, dates, check
│   │   │   ├── invoices/                  the domain: checks/, corrections, premiums, letters, review
│   │   │   ├── database/
│   │   │   │   ├── tables.py              only HIRO's own tables (premiums, rules, letters)
│   │   │   │   └── queries/               premiums.py, rules.py, ...
│   │   │   ├── migrations/                Alembic versions for schema hiro (section 5.2)
│   │   │   ├── integrations/              hippo.py (only app-specific clients)
│   │   │   └── tests/                     pipeline/, invoices/, service/
│   │   ├── frontend/                      React page; shared parts come from packages/ui
│   │   ├── dummy_data/
│   │   └── Dockerfile                     one image: service + pipeline + static page (section 4.3)
│   ├── hippo/  hare/  horse/              the same shape
│   └── haven/ hermes/ hawk/ hound/ herald/   created by `make new-app` when started
│
├── packages/                              shared code, used by every app
│   ├── horizon_kit/                       Python, section 4.1
│   │   ├── pipeline/                      cache, cached step, hashing, params tracking, runtime,
│   │   │                                  runner, the pipeline HTTP server, graph image
│   │   ├── llm/                           providers: groq, gemini, anthropic, mistral, azure,
│   │   │                                  rules; one interface, retries, the flow's "LLM called" event
│   │   ├── service/                       app factory (FastAPI), worker loop, settings base,
│   │   │                                  multipart, flow, health, static page serving
│   │   ├── database/                      connection, runs/reads/documents tables, outbox,
│   │   │                                  corrections, the run_results view helper
│   │   ├── storage/                       documents: Blob Storage in Azure, a folder locally
│   │   ├── horizon/                       the task API client (generated from contracts/)
│   │   └── observability/                 JSON logs, OpenTelemetry, correlation ids
│   └── ui/                                TypeScript: Flow panel, run list, corrections form,
│                                          API client, styles shared by the app pages
│
├── contracts/                             the APIs between the parts, as files (section 4.2)
│   ├── tasks.openapi.yaml                 Horizon's /api/v1/tasks (apps and mail handler → board)
│   ├── inbox.openapi.yaml                 every app's POST /inbox (mail handler → app)
│   ├── app.openapi.yaml                   every app's runs, flow, demo controls (board → app)
│   └── events.md                          task statuses, flow event kinds, what each means
│
├── deploy/
│   ├── local/                             was deploy/docker/: compose.yaml, postgres/init.sh,
│   │                                      .env.example (one file, section 6.1)
│   └── azure/                             Bicep (section 8.9)
│       ├── main.bicep
│       ├── modules/                       network, postgres, keyvault, acr, containerapps, ...
│       └── env/                           dev.bicepparam, test.bicepparam, prod.bicepparam
│
├── analytics/                             later: the dbt project on the reporting login (section 5.4)
│
└── docs/
    ├── architecture.md                    the pictures in section 4 and 8, kept current
    ├── decisions/                         ADRs: 0001-monorepo.md, 0002-one-database.md, ...
    ├── runbooks/                          restore a backup, rotate a key, a mail stuck as Failed
    └── apps/                              one page per app: what it reads, its checks, its tables
```

**Why these names**

- **`board/`, not `dashboard/`:** it is "the board" everywhere in the UI and the docs.
- **`mail/`, not `mailhandler/`:** it is the same kind of top-level part as `board/`.
- **`apps/`:** everything an app is, in one folder. Adding app ten is `make new-app NAME=haven`.
- **`packages/`:** the obvious place to look for "where is the outbox written?".
- **`contracts/`:** the one place where two sides meet.
- **`deploy/local` and `deploy/azure`:** where the code runs, side by side.

**Inside an app, after the shared code moves out**, `apps/hiro/backend/` keeps:

- the steps (`pipeline/nodes/`) and the graph;
- the domain folder (`invoices/`);
- its extra tables and queries;
- its migrations;
- its tests.

That is what makes HIRO HIRO. It shrinks from about 4,900 to about 2,500 lines of Python, and HIPPO, HARE and HORSE shrink more.

---

## 4. The application architecture

### 4.1 `horizon_kit`: the shared Python library

**What moves in, and from where:**

| Into `horizon_kit` | From each app today | Note |
|---|---|---|
| `pipeline.cache`, `pipeline.params_tracking` | identical copies | move as is |
| `pipeline.hashing`, `pipeline.runtime` | 2 versions | merge; tests from both |
| `pipeline.cached`, `runner`, `server`, `app`, `graph_image` | 4 versions | find the real differences (HORSE takes two PDFs; HARE takes a mail, not a PDF) and make them parameters: `InputKind.PDF / PDF_PAIR / MAIL` |
| `llm` | 3 versions | one `LLM` interface, one provider per file, the same retry/timeout/error line everywhere; adds `azure` (section 7.3) |
| `service.multipart`, `service.flow` | identical | move as is |
| `service.worker`, `service.settings` | 4 versions | a base `ServiceSettings` plus each app's extra fields; `run_worker(store, read, horizon)` |
| `service.app` | (new) | `create_service(app_config, routes=...)`: health, `/inbox`, `/api/runs`, flow, demo controls, static page; the app adds its own routes |
| `database.connection`, `database.outbox` | identical | move as is |
| `database.tables` | the shared part of each `tables.py` | `runs`, `reads`, `documents`, `outbox`, `corrections`; apps add tables to the same `MetaData` |
| `horizon` | 4 versions of `integrations/horizon.py` | generated client from `contracts/tasks.openapi.yaml`, plus the outbox sender |
| `storage` | (new) | `DocumentStore`: `put(run_id, bytes) → key`, `get(key)`; `LocalFolder` and `AzureBlob` |
| `observability` | (new) | section 8.7 |

**How an app uses it.** For example, `apps/hiro/backend/service.py` becomes:

```python
from horizon_kit.service import create_service
from invoices.review import Review
from invoices import routes          # premiums page, letters, booking CSV

app = create_service(config="app.toml", review=Review, extra_routes=[routes.router])
```

**Rules for the kit**

- **It never imports an app.** Apps import it.
- **Every change runs every app's tests in CI** (section 9), so a change that breaks HORSE fails in the same PR.
- **It is versioned with the repo,** not published: apps use it as a uv workspace member (`horizon-kit = { workspace = true }`).
- **Extend by parameters and hooks, not by copying.** When an app needs a different behaviour, add a parameter.

**How to do it safely.** Move one module at a time:

1. Pick the identical ones first, then the 2-version ones.
2. For each module, move it, point the four apps' imports at the kit and run all tests.
3. Delete the copies.

For the 4-version modules, diff the four copies first and write down each difference. Each one becomes a parameter, or is a bug that gets fixed. One module per PR.

### 4.2 Contracts between the parts

```
 Outlook ──Graph──▶ mail ──POST /inbox──▶ app service ──HTTP──▶ app pipeline ──▶ LLM
                     │                       │
                     └────POST/PATCH /api/v1/tasks────▶ board ◀── employees (browser)
                                             ▲            │
                                             └─GET flow, demo controls─┘
```

- **`contracts/tasks.openapi.yaml`** (written from `board/app/api/v1/tasks/...`):
  - `POST` (create or take over the mail's card via `mailTask`), `PATCH` (status moves), `GET`;
  - the status machine and its 409 rules;
  - auth: a bearer API key per app.
- **`contracts/inbox.openapi.yaml`:** `POST /inbox`.
  - The multipart parts per input kind (one PDF; two PDFs, old first; a mail).
  - `mailTask`, the `INBOX_TOKEN` header, and idempotency on `mailTask` plus file hash.
- **`contracts/app.openapi.yaml`:** what the board calls on every app.
  - `GET /api/runs/{id}/flow`, the demo controls (reset, pause), `GET /health`.

**How they are used**

- **Python clients and models are generated** (`datamodel-code-generator`) into `horizon_kit.horizon`.
- **The board's request validation** (today hand-written zod in `lib/taskApi.ts`) is checked against the schema by a test.
- **Contract tests in CI** check both sides against the schema:
  - every app's service answers `app.openapi.yaml`;
  - the board answers `tasks.openapi.yaml`;
  - the mail handler's requests validate against `inbox.openapi.yaml`.
- **Changes are additive within `/v1`.** Removing or renaming a field means `/v2`, served alongside `/v1` until every caller has moved.

### 4.3 From three containers per app to two (or one)

| Today | Target | Why |
|---|---|---|
| `<app>-web`: nginx, static files, proxies `/api` | Gone: the service serves the built page (`StaticFiles`) | One less container per app; same origin, no proxy |
| `<app>-runs`: the service | `<app>`: the service + page | It is the app |
| `<app>-pipeline`: the pipeline API | `<app>-pipeline`: unchanged, internal only | Scales separately: CPU and LLM-bound, bursty; the service is light |

All three come from **one image per app**, started with a different command:

- the service: `python -m service`;
- the pipeline: `python -m pipeline.server`.

One build and one tag per app, and no way for the pipeline and service to run mismatched versions.

**Result:** nine apps need 18 containers instead of 27; the four apps today need 8 instead of 12.

**Later, optional:** run the pipeline inside the service's worker process to get one container per app. That is worth doing only if the pipeline never needs to scale on its own; measure first (section 8.7).

### 4.4 `app.toml`: one file that describes an app

```toml
name       = "HIRO"
key        = "hiro"                 # schema, login, container names, URL path
domain     = "invoices"
topic      = "Invoice"              # the mail handler's topic that routes here
input      = "pdf"                  # pdf | pdf_pair | mail
port       = 8001
pipeline_port = 8011
depends_on = ["hippo"]              # HIRO asks HIPPO for policies
```

This one file is read by:

- **The kit:** the service name, schema, input kind and ports.
- **The mail handler:** topic → app routing. Today this is a hand-kept table in `mail_router/apps.py`; it becomes generated from every `apps/*/app.toml`.
- **The local compose file** (generated by `make compose`), the Bicep parameters (one container app pair per `app.toml`), CI (which apps to test) and the board's seed (`AiApp` rows, API keys).

A new app becomes `make new-app NAME=haven`, which:

1. copies a template app;
2. fills in `app.toml`;
3. adds a migration that creates its schema;
4. leaves nothing else to edit by hand.

### 4.5 Frontends

- **`packages/ui`** holds what every app page repeats:
  - the API client (`runs.ts` today, four copies);
  - the Flow panel;
  - the runs list with its columns;
  - the corrections form;
  - the "TEST DATA" banner;
  - the base styles (CSS variables).
- **Each app's `frontend/`** keeps only its own pages, for example HIRO's Checks, Lines and Premiums pages.
- **One npm workspace** at the root, so React, Vite and Vitest versions are the same everywhere.

**Later, optional:** serve every app's page inside the board (`/apps/hiro/...`) as one Next.js site. That gives one login and one look; the cost is that every app's UI moves into the board's build. Decide once the four pages have settled. The shared `packages/ui` makes either path cheap.

### 4.6 The board (`board/`)

- **Keep:** Next.js, Prisma and the Task, TaskEvent, User and AiApp model.
- **Login moves to Microsoft Entra ID** (section 8.6):
  - NextAuth's Microsoft Entra ID provider;
  - roles from Entra groups: `Horizon Admins` and `Horizon Users`;
  - email + password stays only for local development (`LOGIN_PROVIDER=credentials`).
- **API keys per app** move from `.env` into Key Vault (section 8.5). Their hashes stay in the `AiApp` table, as now.
- **The board reads the app list from `AiApp`** (seeded from every `app.toml`), not from the `AI_APPS` environment variable.

### 4.7 The mail handler (`mail/`)

- **`sources/`**, with one interface: `list_new()`, `fetch(id)`, `mark(id, category, flag, folder)`.
  - `local_folder.py` (today's `.eml` folder, for local and CI);
  - `graph.py` (Microsoft Graph, section 7.1).
- **The classifier** uses `horizon_kit.llm`, so it gets the same providers, the same Azure option and the same flow events as the apps.
- **The topic → app table** comes from `app.toml` (section 4.4).

---

## 5. Data

### 5.1 The database (as now, with three additions)

One PostgreSQL server, one database `horizon`, with these schemas:

- `horizon` (the board);
- one per app;
- `horizon_test` (the board's tests).

Each app logs in as itself, owns only its schema, and has its `search_path` set to it. The `reporting` login has read-only access to every schema. Keep all of this.

**Additions:**

1. **The documents move to Blob Storage.**
   - The `documents` table keeps the metadata and a `blob_key`; the bytes go to the container `documents/<app>/<run_id>/<sha256>.pdf`.
   - Why: database size and backup time grow with every PDF today; Blob is about 50x cheaper per GB, has its own retention, and has immutability options.
   - The migration copies existing rows' bytes out, verifies the hash, then sets the column to NULL. The column is dropped one release later.
2. **Retention.**
   - A `retention` setting per app, for example "documents and reads 7 years after DONE" for finance records. The real number comes from Howden's records policy.
   - A nightly job deletes what has expired and records that it did.
3. **A `created_by_task` column on `runs`** (the board's `shortId`). The board and the app can then be joined in reporting without parsing `externalId`.

### 5.2 Migrations: Alembic for the apps, Prisma for the board

**Today:** four hand-written `migrations()` lists and a `schema_version` table.

**Target**
- **Alembic, one migration folder per app** (`apps/<app>/backend/migrations/`).
  - Each app has its own `version_table` in its own schema (`hiro.alembic_version`).
  - The shared tables (`runs`, `reads`, ...) get their migrations from a `horizon_kit` branch, which every app's history depends on.
- **The board keeps Prisma Migrate,** as now.
- **Migrations run as a job before the new version starts** (section 8.4: a Container Apps Job, `alembic upgrade head`), never at service start-up.
  - Then two replicas never race.
  - A failed migration stops the deploy instead of half-starting the app.
- **Rules**
  - Only additive changes in one release: add a column, back-fill, switch the code, then drop in the next release (expand/contract).
  - Every migration has a test that upgrades a database in the previous shape.
- **Baseline:** for each app, generate the first Alembic revision from today's tables (`alembic revision --autogenerate` against an empty schema, compared with the live one), then `alembic stamp head` on the existing databases. No data moves.

### 5.3 The `run_results` view

Keep it as each app's public read model for reporting. Define it in a migration, not rebuilt at every start: the start-up `DROP VIEW` / `CREATE VIEW` in `database/__init__.py` goes away.

### 5.4 Analytics: dbt, later

- **`analytics/`** is a dbt project that reads with the `reporting` login.
  - Sources: `horizon."Task"`, `horizon."TaskEvent"`, `<app>.run_results`.
  - Models: throughput per app, time in each column, how many reads needed corrections, and LLM cost per task.
- **dbt writes only to its own schema** (`analytics`); it never changes an app's schema.
- **SQLAlchemy stays in the apps** for their own tables, as decided earlier.

---

## 6. Configuration and secrets

### 6.1 Locally

- **One `deploy/local/.env`** instead of six. The per-app database passwords move back into it: in a monorepo there is one place to keep them.
- **`stack.sh` keeps generating secrets on the first run.**
- **Names are the same everywhere.** Every app reads `DATABASE_URL`, `HORIZON_URL`, `HORIZON_API_KEY`, `INBOX_TOKEN`, `LLM_PROVIDER` and `LLM_MODEL`; the compose file maps per-app values onto those.

### 6.2 In Azure

- **No secrets in environment files or images.**
  - Container Apps reference Key Vault secrets (`secretRef` with `keyVaultUrl`) through each app's **user-assigned managed identity**.
  - That identity can read only its own secrets.
- **The database without passwords where possible.**
  - Azure Database for PostgreSQL supports Entra ID authentication, so each container app's managed identity becomes a PostgreSQL role (`hiro`, `hippo`, ...) and gets a token instead of a password.
  - The `DATABASE_URL` and the password handling in `ServiceSettings.database()` gain a token provider (`azure-identity`).
- **Blob Storage, Key Vault, the registry and Application Insights** also use managed identity: no keys anywhere.

### 6.3 Safety switches that refuse to start

A new setting, `HORIZON_ENV=local|dev|test|prod`. In `prod`, the board and every app **refuse to start** if any of these hold:

- `LOGIN_REQUIRED` is not true;
- `DEMO_CONTROLS` is true;
- `TEST_DATA` is true;
- `LLM_PROVIDER` is one marked `free_tier` (Groq free, Gemini free, Mistral free);
- the mail source is the local folder.

This turns "never do X in production" from a README sentence into something that cannot happen.

---

## 7. Production integrations

### 7.1 The real mailbox: Microsoft Graph

1. **An Entra app registration** `horizon-mail` with the *application* permission `Mail.ReadWrite`.
   - Exchange Online **RBAC for Applications**, or an **Application Access Policy**, limits it to the one shared mailbox (for example `ai-inbox@howden...`), not every mailbox in the tenant.
   - Use a managed identity, or a certificate credential from Key Vault: no client secret.
2. **Reading:** a delta query on `/users/{mailbox}/mailFolders/Inbox/messages/delta` every `MAIL_POLL_SECONDS`, which returns only what changed since the last run. The delta token is stored in the `mail` schema.
   - Later, add change notifications (a webhook) for near-instant pickup; polling stays as a fallback.
3. **Writing:** today's behaviour maps one-to-one.
   - flag, categories (`Processing`, `Failed`, the topic);
   - mark as read;
   - move to `Inbox/Processed/<Topic>`.
4. **Attachments** come from `/messages/{id}/attachments`; large ones use `$value`.
5. **Tests:** `local_folder.py` stays the source in CI and locally. `graph.py` is tested against recorded responses, and against a test mailbox in the `test` environment.

### 7.2 Writing into the real systems (HIRO first)

- **On Store, HIRO sends its booking rows** (`Review.booking_rows`) to the finance system through a connector in `apps/hiro/backend/integrations/finance.py`.
- **It uses the same outbox pattern as Horizon:** in the same transaction as the Store, then sent with retries, with each attempt visible in the flow.
- **Until the system and its API are known,** the connector writes the CSV it already builds to a Blob container `exports/finance/` that the finance team, or a Logic App, picks up.

### 7.3 LLMs for production data

- **Production requires a provider with a data processing agreement,** EU data residency and no training on inputs. Candidates:
  - **Azure OpenAI or Azure AI Foundry models** in an EU data zone, reached through a private endpoint, with keyless access via managed identity;
  - **Anthropic's commercial API or Claude through a cloud provider,** under a commercial agreement covering EU processing.
- **Free tiers stay for `local` and `dev` with synthetic data only;** section 6.3 enforces this.
- **Every call records its usage** (provider, model, tokens in and out, milliseconds) in the flow and as metrics, so cost per task is visible (section 8.7).
- **LlamaParse** (HIRO, HIPPO, HORSE) is also an external service that sees the full PDF. It needs the same review, or a replacement for production:
  - Azure AI Document Intelligence (layout model) in the same region;
  - or a local parser such as LiteParse, which the mail handler already uses.
- **Decision needed** (section 11).

---

## 8. Azure deployment

### 8.1 Overview

```
                          Microsoft Entra ID (login, groups, managed identities)
                                          │
  employees ──HTTPS──▶ Azure Front Door (WAF, TLS, custom domain horizon.howden...)
                                          │  private link
  ┌───────────────────────── VNet (one per environment) ───────────────────────────────┐
  │  Container Apps environment (workload profiles, internal)                          │
  │    board ─────────── external via Front Door                                       │
  │    hiro  hippo  hare  horse ...   (service + page)   external via Front Door        │
  │    hiro-pipeline ... (internal only, scale 0..n)                                   │
  │    mail (1 replica)                                                                │
  │    jobs: migrate-board, migrate-<app>, retention, init-database                    │
  │                                                                                    │
  │  Private endpoints ──▶ PostgreSQL Flexible Server (schemas as today)               │
  │                    ──▶ Storage account (documents, exports, pipeline cache)        │
  │                    ──▶ Key Vault        ──▶ Container Registry                     │
  │                    ──▶ Azure OpenAI / AI Foundry (EU)                              │
  └────────────────────────────────────────────────────────────────────────────────────┘
        Log Analytics + Application Insights (logs, traces, metrics, alerts)
        Microsoft Graph (the shared mailbox)
```

### 8.2 Compute: Azure Container Apps

| Option | Fit | Verdict |
|---|---|---|
| **Azure Container Apps** | Runs the existing images unchanged; internal and external ingress; scale to zero; jobs for migrations; managed identity; Key Vault references; Dapr not needed | **Recommended** |
| AKS (Kubernetes) | Full control, but a cluster to run, upgrade and secure; overkill for ~10 services | Only if Howden IT requires it |
| App Service for Containers | Fine for the board, clumsy for internal-only services and jobs | No |
| Azure Functions | Would mean rewriting the services | No |

**Per environment:** one Container Apps environment on the **workload profiles** plan, inside the VNet.

- **The board and each app's service:** external ingress, reachable only via Front Door. Ingress is restricted to Front Door's service tag and header `X-Azure-FDID`.
  - 1 replica minimum in prod, so there is no cold start for employees; 0 in dev.
- **The pipelines:** internal ingress only.
  - Scale on concurrent HTTP requests (0 to n).
  - Today's `READ_WORKERS` becomes the service's concurrency, and the pipeline's replica count follows it.
- **The mail handler:** exactly 1 replica, with no ingress. Two pollers would take the same mail; the `Processing` flag prevents double work, but there is no reason to risk it.
- **Jobs (Container Apps Jobs):**
  - `migrate-board` (`prisma migrate deploy`) and `migrate-<app>` (`alembic upgrade head`), started by the pipeline (section 9) before a new revision gets traffic;
  - `init-database` (today's `postgres/init.sh`: roles and schemas; idempotent);
  - `retention` (nightly, cron);
  - `dbt` (later, nightly).

### 8.3 Database: Azure Database for PostgreSQL – Flexible Server

- **PostgreSQL 17,** matching the local `postgres:17-alpine`. Private access only (VNet integration, no public endpoint).
- **Size**
  - dev: Burstable B1ms;
  - test: B2s;
  - prod: General Purpose D2ds_v5, zone-redundant high availability.
- **Backups:** automatic point-in-time restore, 7 days in dev and 35 in prod; geo-redundant backup in prod.
  - A restore runbook in `docs/runbooks/restore-database.md`, rehearsed once per quarter in `test`.
- **Entra ID authentication on.** Each container app's identity becomes the PostgreSQL role of the same name (section 6.2). `postgres` (admin) is used only by the `init-database` job and by people through PIM (time-limited).
- **The same schemas, roles and `reporting` login** as locally. `init.sh` runs as a job, so local and Azure are created by the same script.
- **Moving data in:** none. Production starts empty: only test data exists today, and test data never goes to production. `test` can be seeded from the demo samples.

### 8.4 Images and the registry

- **Azure Container Registry** (Premium in prod, for private link and geo-replication; Basic in dev), shared by the environments.
  - The environments pull with managed identity (`AcrPull`).
- **One image per deployable:** `board`, `mail`, `hiro`, `hippo`, `hare`, `horse` (and the planned apps). The app image runs as the service or the pipeline depending on its command.
- **Tags:** the git SHA, which never moves. A deploy pins a SHA; promotion to `test` and `prod` reuses the same image, never a rebuild.
- **Hardening**
  - non-root user and read-only root filesystem (the services already store nothing locally once the documents and the cache are in Blob);
  - `python:3.14-slim` and `node` LTS base images, rebuilt weekly through Dependabot plus CI;
  - Microsoft Defender for Containers scans images.

### 8.5 Secrets: Key Vault

| Secret | Used by |
|---|---|
| `board-auth-secret` | board (NextAuth) |
| `<app>-horizon-api-key` | the app (its hash is in the board's `AiApp` table) |
| `inbox-token` | mail, every app |
| `llm-*` (only for providers without managed identity) | apps, mail |
| `llamaparse-api-key` (if kept) | HIRO, HIPPO, HORSE |
| `mail-graph-certificate` (if not using managed identity) | mail |

- **Access** is Azure RBAC, not access policies.
  - Each app's identity gets `Key Vault Secrets User` only on its own secrets (secret-level role assignment).
- **Rotation:** API keys and the inbox token rotate every 90 days by a script in `deploy/azure/scripts/rotate.sh`, which accepts old and new keys for one overlap window.
  - The board then accepts two key hashes per app for a while; this is a small change in `lib/apiKey.ts`.
- **Soft delete and purge protection on.**

### 8.6 Identity, access and network

- **Employees log in to the board with Entra ID** (single sign-on, MFA from Howden's conditional access).
  - The app pages accept the same login: Container Apps built-in authentication with the same app registration, or a board-issued session cookie on the shared parent domain.
- **Roles** come from Entra groups, mapped by the board: `Horizon Admins` (admin page, demo controls in non-prod) and `Horizon Users`.
- **App-to-app calls** (service → pipeline, apps → board, mail → apps) stay inside the VNet.
  - They keep their bearer keys, from Key Vault.
  - Later they can move to Entra tokens between managed identities (each service validates the caller's token audience), which removes the shared keys entirely.
- **Network**
  - Public: only Front Door, with WAF on the OWASP rule set and rate limiting on `/api/auth/*`.
  - Everything else uses private endpoints; outbound goes through a NAT gateway with a fixed IP, for allow-lists at LLM providers and Howden systems.
- **Data protection:** a DPIA (data protection impact assessment) for processing policyholder data with LLMs, before go-live. Section 7.3 is part of it.

### 8.7 Observability

- **Logs:** every service logs JSON lines to stdout (`horizon_kit.observability`, `structlog` or the standard `logging` with a JSON formatter). Container Apps sends them to **Log Analytics**.
- **Traces:** OpenTelemetry in every Python service (FastAPI, httpx/urllib, SQLAlchemy instrumentation) and in the board (`@vercel/otel` or `@azure/monitor-opentelemetry`), exported to **Application Insights**.
  - **The task's `shortId` and `externalId` travel as trace attributes and HTTP headers** (`X-Horizon-Task`). One task can then be followed from the mail through the board, the service, the pipeline and the LLM in one end-to-end trace view.
  - That is the production version of "Show the flow"; the flow page stays as the employee-facing view.
- **Metrics and alerts** (Azure Monitor):

  | Alert | Threshold (start) |
  |---|---|
  | A service is unhealthy or restarting | 2 restarts in 10 min |
  | Outbox rows not sent | oldest > 5 min |
  | Mail marked `Failed` | any |
  | Tasks in `RUNNING` | > 15 min |
  | LLM error rate | > 5% over 15 min |
  | Monthly LLM cost | > budget |
  | DB CPU / storage | > 80% |
  | Front Door 5xx | > 1% |

- **Dashboard:** one Azure Workbook with tasks per hour per app, time per column, LLM latency and cost, and failures.

### 8.8 Environments

| | `local` | `dev` | `test` | `prod` |
|---|---|---|---|---|
| Where | laptop, compose | Azure, own subscription or resource group | Azure | Azure, own subscription |
| Data | synthetic (`dummy_data`) | synthetic | synthetic + anonymised samples | real |
| `TEST_DATA` banner | on | on | on | off |
| `DEMO_CONTROLS` | on | on (admins) | off | off (enforced) |
| Login | credentials | Entra | Entra | Entra |
| Mail source | folder | folder (Blob-mounted) or a test mailbox | test mailbox | the real shared mailbox |
| LLM | free tiers allowed | free tiers allowed | production provider | production provider (enforced) |
| Deploy | `make up` | every merge to `main` | manual approval | manual approval, after `test` |
| Scale | — | to zero | 1 replica | ≥1, zone-redundant DB |

Keep `prod` in its own subscription. Policies, budgets and role assignments then cannot leak between production and non-production.

### 8.9 Infrastructure as code: Bicep

**Bicep, not Terraform:** the target is Azure only, and Bicep needs no state file to protect. Azure Verified Modules (AVM) supply tested building blocks.

```
deploy/azure/
  main.bicep                    one deployment per environment (resource group scope)
  modules/
    network.bicep               VNet, subnets, NAT gateway, private DNS zones
    monitoring.bicep            Log Analytics, Application Insights, alerts, workbook
    registry.bicep              ACR (shared; separate deployment)
    keyvault.bicep              Key Vault, RBAC
    storage.bicep               documents, exports, cache containers; lifecycle rules
    postgres.bicep              Flexible Server, Entra admin, private access
    containerapps-env.bicep     the environment, workload profiles
    app.bicep                   one AI app: identity, service + pipeline apps, migrate job,
                                its secrets' role assignments — called once per app.toml
    board.bicep  mail.bicep  jobs.bicep
    frontdoor.bicep             Front Door, WAF policy, routes, custom domain, certificate
  env/
    dev.bicepparam  test.bicepparam  prod.bicepparam
  scripts/
    bootstrap.sh                one-time: subscription, resource groups, GitHub OIDC identity
    rotate.sh
```

`what-if` runs in every PR that touches `deploy/azure/`, so a reviewer sees exactly which Azure resources a change will create, change or delete.

### 8.10 Cost (order of magnitude)

These are rough monthly figures for the four apps, in an EU region, at list prices. Verify them with the Azure pricing calculator before deciding.

| Item | dev | prod |
|---|---|---|
| Container Apps (consumption / small dedicated profile) | ~€20–60 (scales to zero) | ~€150–350 |
| PostgreSQL Flexible | ~€15 (B1ms) | ~€250–350 (D2ds_v5, HA) |
| Front Door Standard + WAF | — (or shared) | ~€35 + WAF ~€20+ |
| Storage, Key Vault, ACR | ~€10–25 | ~€50–100 (ACR Premium) |
| Log Analytics / App Insights | ~€10–30 | ~€50–150 (depends on log volume) |
| **Infra total** | **~€60–150** | **~€550–1,000** |
| LLM usage | free tiers | usage-based: measure tokens per task in `test`, multiply by mail volume |

The largest unknown is LLM usage. Section 8.7's per-task cost metric settles it in `test` before go-live.

### 8.11 Region

- **Use an EU region with every service above available:**
  - Container Apps with workload profiles;
  - PostgreSQL Flexible Server with zone-redundant HA;
  - the chosen LLM models in an EU data zone.
- **Candidates:** Sweden Central (often first for new AI models) and West Europe.
- **Check Denmark East** if Danish data residency is a requirement; verify its service list first.

---

## 9. CI/CD: GitHub Actions

### 9.1 On every pull request (`ci.yml`)

1. **Detect what changed** (`dorny/paths-filter`): `packages/` changes run everything; `apps/hiro/` runs HIRO; `board/` runs the board and the contract tests.
2. **Lint and types:**
   - Python: `ruff check`, `ruff format --check`, `mypy` (strict on `packages/horizon_kit`);
   - TypeScript: `eslint`, `tsc --noEmit`.
3. **Unit tests:**
   - `uv run pytest apps/<app>` and `packages/horizon_kit`;
   - `npm test -w board -w apps/*/frontend`.
4. **Database tests** against a `postgres:17` service container:
   - every app's Alembic upgrade from empty, and from the previous release's shape;
   - the board's Prisma migrations and tests (`horizon_test`).
5. **Contract tests** (section 4.2).
6. **An end-to-end smoke test** with compose: start the stack with the `rules` LLM provider and the dummy mailbox, drop one mail per topic, and assert that each card reaches `READY` on the board with a complete flow. No external API is called, so it is stable and free.
7. **Build the images** (no push), and scan them with Trivy.
8. **`az deployment group what-if`** for `deploy/azure/` changes.

### 9.2 On merge to `main` (`deploy.yml`)

1. Build and push the images, tagged `<sha>`, to ACR. GitHub logs in to Azure with **OIDC federated credentials**: no stored Azure secret.
2. Deploy to `dev`:
   - Bicep with the new image tags;
   - run the migrate jobs and wait for success;
   - update the container apps to the new revision.
3. Smoke-test `dev` (health endpoints, one synthetic mail).
4. Promote to `test`, then to `prod`, through GitHub **environments** with required reviewers. The same SHA, no rebuild.
5. **Rollback:** Container Apps keeps the previous revisions; traffic is switched back with one command. Because migrations are only expand/contract (section 5.2), the old revision still works against the migrated database.

### 9.3 Housekeeping

- **Dependabot** for pip (uv), npm, GitHub Actions and Docker base images, weekly.
- **CodeQL** for Python and TypeScript.
- **Secret scanning and push protection on.** This is a strong safety net, given the `.env` files and customer PDFs.
- **Branch protection on `main`:** PR required, CI green, one review.

---

## 10. The roadmap

Each phase ends in a working system and can be paused after.

### Phase 0: freeze and baseline (½ day)
- Commit and push the current uncommitted work in all six repositories (the folder restructure, Horizon's compose).
- Tag every repository `pre-monorepo`.
- Record today's test counts as the baseline.
- **Done when** every repository is clean and tagged.

### Phase 1: one repository (1–2 days)
- Import hiro, hippo, hare, horse and mailhandler with their history (section 3.1) into `apps/<app>/` and `mail/`; rename `dashboard/` to `board/`; `deploy/docker/` becomes `deploy/local/`.
- Root `pyproject.toml` as a uv workspace, root `package.json` with npm workspaces.
- The compose file builds from inside the repo; the `*_PROJECT_DIR` settings disappear.
- One `.env` (section 6.1).
- Archive the old repositories, each with a README pointing to the monorepo.
- **Done when** `make up` from a fresh clone starts everything and every test suite passes with the same counts as Phase 0.

### Phase 2: CI (1 day)
- `ci.yml` steps 1–5 and 7 (lint, tests, database tests, build); branch protection.
- Fix whatever `ruff` and `mypy` find, or baseline it.
- **Done when** a PR shows green checks for exactly the parts it touched.

### Phase 3: `horizon_kit` (1–2 weeks, one module per PR)
1. Identical modules: `cache`, `params_tracking`, `multipart`, `flow`, `connection`, `outbox`.
2. Two-version modules: `hashing`, `runtime`.
3. `llm` (three versions): one interface, with tests per provider using fakes, as today.
4. The pipeline runtime (`cached`, `runner`, `server`, `app`, `graph_image`): input kinds as a parameter.
5. The service (`worker`, `settings`, `create_service`), the Horizon client and the shared tables.
6. `app.toml` and `make new-app`.
- **Done when** no file is copied between apps (a CI check compares hashes of `apps/*/backend/**/*.py` and fails on duplicates), and all tests pass.

### Phase 4: contracts (3–5 days)
- Write the three OpenAPI files from the current code; generate the Python client; add the contract tests and the end-to-end smoke test (`ci.yml` step 6).
- **Done when** changing a field on one side fails CI until the other side follows.

### Phase 5: two containers per app, shared UI (3–5 days)
- The service serves the page; `<app>-web` and nginx are removed; one image per app.
- `packages/ui` with the Flow panel, the runs list, the API client and the banner.
- **Done when** local is 2 containers per app and the app pages look and behave as before.

### Phase 6: data foundations (1 week)
- Alembic baseline per app and `alembic stamp head` on existing databases; migrations become a job, not a start-up step; the `run_results` view moves into a migration.
- `DocumentStore` with `LocalFolder`; documents move out of the database locally; the column is dropped one release later.
- `HORIZON_ENV` and the refuse-to-start checks (section 6.3).
- Structured logs and OpenTelemetry, with Aspire Dashboard or Jaeger locally.
- **Done when** a fresh database is built only by migrations, and no service writes to its own disk.

### Phase 7: Azure `dev` (1 week)
- `bootstrap.sh`: subscription and resource groups, the GitHub OIDC identity, ACR.
- Bicep modules for `dev`: network, monitoring, Key Vault, storage, PostgreSQL, Container Apps, Front Door.
- `AzureBlob` for `DocumentStore`; the Entra token provider for PostgreSQL.
- `deploy.yml` to `dev`.
- **Done when** a merge to `main` is live in `dev` within ~15 minutes, and a synthetic mail dropped into the dev mailbox folder reaches `READY` with a full trace in Application Insights.

### Phase 8: production integrations (2–3 weeks, partly waiting on Howden IT)
- The Entra app registration and mailbox access policy; `mail/sources/graph.py`; tests against a test mailbox.
- Entra login for the board and the app pages; roles from groups.
- The production LLM provider (section 7.3) and the LlamaParse decision.
- The DPIA, the records-retention numbers and the `retention` job.
- HIRO's finance connector (CSV to Blob first; section 7.2).
- **Done when** `test` processes the test mailbox end to end with production-grade providers and login.

### Phase 9: production (1 week, plus a hypercare period)
- The `prod` subscription and parameters; zone-redundant database; alerts wired to a channel or on-call.
- A restore rehearsal; a key rotation rehearsal; a load test with the expected daily mail volume x3.
- **Go-live checklist:**
  - `HORIZON_ENV=prod` and the start-up checks pass;
  - no free-tier provider is configured;
  - `TEST_DATA=false`;
  - backups are verified;
  - the runbooks are written;
  - the owners named per app (CODEOWNERS).
- Start with one app (**HIRO** or **HIPPO**) on the real mailbox and move other topics to it one at a time; the mail handler routes topics not yet live to `Other` (a person).

### Phase 10: after go-live
- The dbt project (`analytics/`) and a reporting workbook.
- The five planned apps, each from `make new-app`.
- Optional: app pages inside the board (section 4.5); Entra tokens between services instead of keys (section 8.6); Graph change notifications instead of polling.

**Total to production:** about 8–12 weeks of one developer's focused time, of which Phase 8 depends most on others (Howden IT for Entra, Exchange and the finance system; legal for the DPIA and the LLM agreement). Start those conversations during Phase 1, not in Phase 8.

---

## 11. Decisions needed

| # | Decision | Recommendation | Who |
|---|---|---|---|
| 1 | Monorepo or keep separate repos | Monorepo `horizon` | you |
| 2 | Production LLM provider | Azure OpenAI / Foundry in an EU data zone, or a commercial Anthropic agreement with EU processing | you + legal / IT |
| 3 | PDF parsing in production (LlamaParse sees the whole PDF) | Azure AI Document Intelligence, or a local parser | you + legal |
| 4 | Azure region | Sweden Central or West Europe (check Denmark East) | IT |
| 5 | Subscriptions | `prod` separate from `dev` + `test` | IT |
| 6 | Mailbox access | Graph, application permission scoped to one shared mailbox | Exchange admin |
| 7 | Records retention per app | from Howden's records policy | compliance |
| 8 | App pages inside the board, or separate | Separate for now; revisit after Phase 5 | you |
| 9 | Finance system connection for HIRO | CSV to Blob until its API is known | finance IT |

## 12. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| The monorepo import loses history or breaks paths | Lost blame / broken build | `filter-repo` per repo, verify `git log --follow` on a few files, Phase 0 tags to go back to |
| Merging four drifted versions changes behaviour silently | Wrong extraction in one app | One module per PR, all apps' tests in CI, write each difference down before merging, the realistic-invoice tests as the guard |
| Mailbox permissions take long to approve | Phase 8 slips | Ask in Phase 1; dev and test can run on the folder source meanwhile |
| LLM costs higher than expected | Budget | Per-task cost metric in `test`, budget alert, the cheaper model per step via `hyperparams.py` |
| Customer data reaches a non-approved service | GDPR breach | The start-up checks (section 6.3), egress through NAT with an allow-list, the DPIA |
| A migration fails in prod | Downtime | Migrate job before the traffic switch, expand/contract only, PITR backup, rehearsed restore |
| One developer is the only one who knows the system | Bus factor | This plan, ADRs, runbooks, `docs/apps/`, CI that explains failures |

## 13. What not to do

- **Don't split into microservices per step,** or add a message broker (Service Bus, Kafka) now. The outbox plus HTTP plus one database covers the volume of a broker's mailbox. Revisit only if one app needs to fan out to many consumers.
- **Don't let apps read each other's schemas,** even though it is one database. Use the API (HIRO → HIPPO), or `reporting` for analytics.
- **Don't publish `horizon_kit` to a package feed** while it lives in the same repo as every user.
- **Don't build a "platform" before the second Azure environment exists.** Bicep modules per real need, nothing speculative.
- **Don't move to Kubernetes** unless Howden IT requires it.
- **Don't migrate any test data into production.**

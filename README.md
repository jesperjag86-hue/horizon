# Horizon – AI Task Board

## TL;DR

**Horizon** is one shared board where employees see and follow up on everything the company's AI applications produce. Every result an AI produces gets seen, handled, and never left behind.

- **The AI apps do the reading.** **HIRO** reads invoices, **HIPPO** reads insurance policies (UW lines), and **HORSE** compares an old and a new policy. Each picks up PDFs by itself and reports every task to Horizon.
- **Horizon shows the status by color.** 🟠 The AI is still reading. 🟢 The result is ready for an employee. 🔴 It has waited more than 3 days. ⚪ It is completed.
- **People only validate.** Clicking a task opens it in the AI app that made it. There an employee checks the result and stores it, for example in the finance system or the administrative tool. Horizon then moves the task to **Completed**, with who did it and when.
- **Built to grow.** Each AI app runs and is deployed on its own, and talks to Horizon through a simple API with three calls: *started*, *ready*, *stored*. New AI apps join the same way.
- **The gain for the back-office.**
  - **Faster:** documents are read the moment they arrive, not when someone gets to them.
  - **Fewer staff hours:** sorting, forwarding, retyping and comparing are automated. Staff only validate, so the same volume needs fewer people.
  - **Higher throughput:** the AI apps work in parallel, around the clock, with no slowdown at month-end or renewal peaks.
  - **Lower latency:** from mail received to result stored, nothing waits for a person except the final check.
  - **Fewer manual errors:** no retyping. The AI flags what it's unsure about, and a person checks every result before it is stored.

  See [Why Horizon](#why-horizon-the-business-case) for how to measure it.
- **Next step: the mail handler.** It reads the incoming mail and forwards each PDF to the right AI app automatically. From email to result, everything runs by itself; a person is needed only to validate (and to route the rare mail the handler is unsure about). See [To do](#to-do).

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

| Color | Meaning |
|---|---|
| 🟠 Orange | The AI app is still running the task |
| 🟢 Green | The task is ready for an employee |
| 🔴 Red | The task has been ready for **more than 3 days** and nobody has completed it |

Results are checked and stored in the AI app that made them, not in Horizon. Clicking a ready task opens that AI app's result page. When the employee stores the result there, the AI app tells Horizon, and the task moves to the **Completed** column, with who stored it and when. The column shows the 10 most recent; **See all completed →** opens the full history. A running task has no result yet, so clicking it opens Horizon's own task page. The board refreshes every 30 seconds.

| Part | Where | Status |
|---|---|---|
| Horizon (the board) | this folder | ✅ built |
| HIRO, HIPPO, HORSE (the AI apps) | [`ai-applications/`](ai-applications/README.md) | ✅ built (Claude reading, or dummy data) |
| Integration plan for the AI app teams | [`plans/ai-app-integration-plan.md`](plans/ai-app-integration-plan.md) | ✅ written |
| Mail handler: fake version for development (sample mails, routing rules, hand-over to the apps, mailbox page, "Needs routing" in Horizon) | [`ai-applications/mailhandler/`](ai-applications/README.md#fake-mail-handler-development) | ✅ built |
| Mail handler: real mailboxes, AI classification, virus scan | [`plans/mail-handler-plan.md`](plans/mail-handler-plan.md) | 📝 to do |

## To do

**Mail handler: email in, results out, people only validate.** Today PDFs must be put into the AI apps' inbox folders. The mail handler will:
1. read the shared mailboxes (for example `invoices@` and `policies@`)
2. keep the PDF attachments
3. decide which AI app each one belongs to: the receiving address, known senders, two policy PDFs for HORSE, keywords, and Claude only when the rules don't decide
4. hand the PDFs to that app's inbox

When it's unsure, it never guesses: it creates a **"Needs routing"** task in Horizon, and a person picks the app with one click.

The result: **humans are needed only in the validation step.** The full plan, with routing rules, safety, the step-by-step to-do list and open questions, is in [`plans/mail-handler-plan.md`](plans/mail-handler-plan.md).

## How to run

Everything runs in Docker. You need **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** and **`make`** (already on macOS and Linux), nothing else: no Node, npm, Python or uv. Every command goes through the [`Makefile`](Makefile); `make help` lists them all.

```bash
make up       # start everything with the production images (as in Kubernetes)
make dev      # start everything for development: your code is mounted in, changes reload by themselves
make down     # stop everything (data is kept)
```

Then open **http://localhost:3000**, log in with one click, and press **Reset demo**. Both start Horizon, HIRO, HIPPO, HORSE and the mail handler, and print the addresses and the admin login when everything is healthy:

| Service | Address |
|---|---|
| Horizon | http://localhost:3000 |
| HIRO, HIPPO, HORSE | http://localhost:8001, 8002, 8003 |
| Mail handler (mailbox) | http://localhost:8004 |

**All commands:**

| Command | What it does |
|---|---|
| `make up` | Start everything with the production images |
| `make dev` | Start everything for development (Horizon: `next dev`; apps: `uvicorn --reload`) |
| `make down` | Stop everything; the data is kept |
| `make logs` | Follow the logs (`make logs s=hiro` for one service) |
| `make ps` | Containers and their health |
| `make shell s=horizon` | A shell inside a running container |
| `make reset` | Stop everything and **delete all data** (asks first) |
| `make test` | All tests: Horizon (`make test-horizon`) and Python (`make test-python`) |
| `make typecheck` | Type-check Horizon |
| `make migration name=add_x` | Create a database migration after changing `prisma/schema.prisma` |
| `make studio` | Browse Horizon's database at http://localhost:5555 |
| `make demo-html` | Rebuild the stand-alone demo (`demo/horizon-demo.html`) |
| `make images` | Build the six production images |
| `make k8s-deploy` … | Kubernetes, see below |

`make up` and `make dev` use the same data, so you can switch between them. `make test` and the other development commands run in throwaway containers; they work whether or not the services are running.

**Admin:** log in as the admin to create and deactivate employee accounts on the **Admin** page.

**Settings** are in `docker/.env`. The first `make up` or `make dev` creates it with fresh secrets, an admin password, the tokens and an API key per app; it is not in git. To change a setting, edit it and run `make up` (or `make dev`) again. For example:
- **Demo mode** is on by default (`DEMO_MODE=true`). **Never use demo mode in production:** anyone could log in without a password.
- **Reading with Claude:** set `ANTHROPIC_API_KEY=…` and `DEMO_MODE=false`.

**How the containers fit together:**

| Container | Production image runs | Data volume |
|---|---|---|
| `horizon-migrate` | once, before Horizon: `prisma migrate deploy` + first-start data (admin, demo accounts, the apps' API keys) | `horizon-data` |
| `horizon` | `node server.js` (Next.js standalone) | `horizon-data` (database) |
| `hiro`, `hippo`, `horse` | the Python app | `hiro-data`, `hippo-data`, `horse-data` |
| `mailhandler` | the Python app | `mail-data` (mailbox) |

- **Hand-over over HTTP:** the mail handler sends each PDF, with its mail note, to the app's `POST /inbox`, protected by `INBOX_TOKEN`. No volumes are shared between containers, exactly as in Kubernetes.
- **Non-root:** every production container runs as a normal user. `/health` (apps) and `/api/health` (Horizon) are the health checks.
- **Addresses:** inside Docker the containers use service names (`http://horizon:3000`); the links you click use `localhost`.
- **Files:** [`Dockerfile`](Dockerfile) builds Horizon's images (runtime, migrate, dev), `ai-applications/*/Dockerfile` the apps, `ai-applications/Dockerfile.dev` the apps' development image; [`docker/docker-compose.yml`](docker/docker-compose.yml) ties them together and [`docker/docker-compose.dev.yml`](docker/docker-compose.dev.yml) adds the development setup.

**Troubleshooting:**
- **A port is in use:** `make up`/`make dev` names the program on 3000 or 8001–8004; stop it and try again.
- **Something is stuck:** `make logs`, or `make down` then `make dev`.
- **Start over with empty data:** `make reset`.

## Run on Kubernetes

The same six images deploy to Kubernetes with the Kustomize manifests in [`k8s/`](k8s/README.md): a Deployment, Service and volume per service, an init container for Horizon's database step, a ConfigMap, Secrets, an Ingress, and health checks.

```bash
make k8s-deploy   # local cluster: build the images, create the secrets, apply k8s/overlays/local
make k8s-status   # pods, services, ingress
make k8s-delete   # remove everything, including the data
```

Then open http://horizon.localtest.me. For a real cluster, see [`k8s/README.md`](k8s/README.md).

## Quick demo (no install)

Open **`demo/horizon-demo.html`** in any browser by double-clicking it. It is a stand-alone dummy version: it needs no Node.js, database or server.
- Log in with `anna@horizon.demo`, `peter@horizon.demo` or `admin@horizon.demo`. The password for all of them is `demo`.
- Fake HIRO, HIPPO and HORSE create new tasks by themselves. Each task starts orange and turns green when the fake job finishes.
- Click **Fast-forward 1 day** to see ready tasks turn red after 3 days.
- Your changes are saved in your browser only. **Reset demo** starts over.

For the full guide, including a short presentation script and troubleshooting, see **[demo/README.md](demo/README.md)**.

## The AI applications

HIRO, HIPPO and HORSE are in **[ai-applications/](ai-applications/README.md)**. Each is its own Python (FastAPI) service, deployed separately from each other and from Horizon. Each one:
- picks up PDFs from an inbox folder
- reads them with Claude, or with a dummy reader (it reads only the PDF title and makes up a result) when no API key is set
- reports each task to Horizon
- lets employees check and store the result, which moves the task to Completed in Horizon

## Demo mode

Demo mode uses **the same flow as production, with dummy data**. **Every PDF comes through the mailbox:**
1. The fake mail handler (MAIL) receives a sample mail now and then and routes its PDFs to the right AI app.
2. The AI app (HIRO, HIPPO or HORSE in `ai-applications/`, also in demo mode) reads them with the dummy reader. That reader reads only the PDF title and makes up a result, taking 8–22 seconds like a real read.
3. The app reports the task to Horizon through the normal API, including the mail it came from.

The AI apps accept no PDF that didn't come through the mailbox.

Clicking a ready task opens the real AI app, and **Store** there moves the task to Completed in Horizon.

Horizon adds the demo conveniences:
- **Log in as demo user** buttons on the login page (Anna Jensen, Peter Holm, Admin). The AI apps have one-click login too.
- **Demo controls** bar:
  - **Pause AI apps** pauses the AI apps and the fake incoming mail.
  - **New task now** makes a new mail arrive in the mail handler.
  - **Reset demo** empties Horizon, the AI apps and the mailbox, and then the starting mails arrive.
  - **Fast-forward 1 day** only changes dates in Horizon.
  - The bar shows whether each AI app is reachable: green when running, amber when paused, red when it can't be reached.
- The board refreshes every 2 seconds, and a message pops up when an app starts, finishes or stores a task.

**Start it** with `make up` or `make dev`, log in with one click, and press **Reset demo**. The starting mails arrive in the mailbox: two invoices, a policy, a renewal and one unclear mail. Each shows as **Running** in the mailbox for about 5 seconds; then the PDFs go to HIRO, HIPPO and HORSE, and the cards appear on the board. The unclear mail becomes a **MAIL** "Route mail" card. To see tasks turn red, use **Fast-forward 1 day** a few times.

Demo mode is switched on with `DEMO_MODE=true` in `docker/.env`, for Horizon and all the apps at once; they share `DEMO_CONTROL_TOKEN` for the demo controls.

Things to know:
- **Reset demo** deletes **all** tasks in Horizon and all data in the AI apps and the mail handler, then the starting mails arrive.
- **Fast-forward 1 day** really changes the tasks' dates in Horizon's database.
- **Turning demo mode off:** without `DEMO_MODE=true` the AI apps read PDFs for real (with Claude, or the dummy reader if no API key is set). They still only accept PDFs that came through the mailbox.
- **Never use demo mode in production.** Anyone could log in without a password.
- For a demo with nothing to install, use the stand-alone `demo/horizon-demo.html`.

## Connecting an AI app

The full integration plan for HIRO, HIPPO and HORSE, with what each app sends, how to write a good result, error handling and the rollout checklist, is in **[plans/ai-app-integration-plan.md](plans/ai-app-integration-plan.md)**.

Each app sends its own API key: `Authorization: Bearer <key>`. The key decides which app (HIRO/HIPPO/HORSE) the task belongs to. `externalId` is the app's own job id.

**1. Job starts: create the task (orange)**
```bash
curl -X POST http://localhost:3000/api/v1/tasks \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"externalId":"job-123","title":"nordlys_office_invoice_4471.pdf","description":"Read supplier, amount and due date."}'
```

**2. Job finishes: mark it ready (green)**
```bash
curl -X PATCH http://localhost:3000/api/v1/tasks/job-123 \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","result":"Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve.","resultUrl":"https://hiro.internal/results/123"}'
```

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/tasks` | Create a task (`status` = `RUNNING` by default, or `READY`). Re-posting the same `externalId` updates the task instead of making a duplicate. |
| `PATCH` | `/api/v1/tasks/{externalId}` | Update `status`, `title`, `description`, `result` or `resultUrl`; `"status":"DONE"` (+ `completedBy`) when the result is stored |
| `GET` | `/api/v1/tasks/{externalId}` | Read one task. `status: "DONE"` means an employee has completed it. |
| `GET` | `/api/v1/tasks` | List the app's open tasks |

Fields:
- `externalId`: the app's own job id (required on create)
- `title`: the name of the file the AI app processes (required on create). HORSE sends both files, for example `old.pdf vs new.pdf`.
- `description`: what the AI app is asked to do. Shown while the task is running.
- `result`: what the AI app found. Send it together with `"status":"READY"`.
- `resultUrl`: a link to the full AI output
- `status`: `RUNNING` or `READY`

**The result is only shown when the task is done.** While a task is `RUNNING`, its card shows just the AI app and the file name; nobody knows the result yet. When the app sets `READY`, the card shows the `result`, and the task page shows it in the **Result** section. The `description` is shown on the task page.
Responses: `401` bad key, `400` invalid body, `404` unknown task, `409` task already completed (or `DONE` sent while still running).

When the employee has stored the result in the AI app, the app sends `PATCH /api/v1/tasks/{externalId}` with `{"status":"DONE","completedBy":"<employee email or name>"}`, and the task moves to Completed. See the integration plan for the full flow.

The 3-day clock starts when the task first becomes `READY`. Updating the task again does not reset it.

## Tests

```bash
make test
```
Horizon's tests use a throwaway `prisma/test.db`. They cover the color rules (including the exact 3-day boundary), the API and demo mode. The Python tests cover the AI apps, the hand-over and the mail handler.

## Production notes
- `AUTH_SECRET` must be a long random value: `openssl rand -base64 32`.
- Set `AUTH_TRUST_HOST=true`, or set `AUTH_URL` to the public URL.
- SQLite is fine for a single server. To move to PostgreSQL, change `provider` in `prisma/schema.prisma` and `DATABASE_URL`.

## Project layout
```
app/page.tsx                     board (Overdue / Ready / Running / Completed columns)
app/login/page.tsx               login form
app/admin/                       users + API keys (admins only)
app/actions.ts                   login, logout
app/api/v1/tasks/                REST API for the AI apps
lib/taskColor.ts                 the color rules
lib/board.ts                     board logic shared with the demo: labels, columns, sorting, time texts
lib/demoData.ts                  demo accounts, fake jobs and starting board, shared with the demo
lib/demoMode.ts, demoServer.ts   demo mode switch; passes the demo controls on to the AI apps
app/tasks/[id]/page.tsx          task page (task, process, result)
lib/apiKey.ts                    API key generation / hashing / lookup
auth.ts, auth.config.ts          Auth.js (email + password)
middleware.ts                    every page needs login, except /login and the API
prisma/schema.prisma            database; changes as migrations in prisma/migrations/
scripts/bootstrap.ts             first-start data: admin, demo accounts, API keys
scripts/docker.sh                used by make up / dev / down / ...
scripts/build-demo.ts            builds the single-file demo
Makefile                         every command (make help)
Dockerfile, docker/              images and Docker Compose
k8s/                             Kubernetes manifests
ai-applications/                 HIRO, HIPPO, HORSE and the mail handler (Python)
demo/src/                        demo source (template.html + demo.ts)
demo/horizon-demo.html           generated single-file demo (do not edit by hand)
```

## Shared code between the app and the demo

The board rules live in **`lib/board.ts`** (plus `lib/taskColor.ts`). Both versions use them:
- the real app (`app/page.tsx`, `components/TaskCard.tsx`)
- the demo (`demo/src/demo.ts`)

They cover the colors, the 3-day rule, status labels, column titles and order, sorting, the "5 min ago" texts, date formatting, and the texts on the task detail page. Change them once and both versions follow.

`lib/board.ts` must stay free of Node, Prisma, React and DOM code, so it can run in both places.

**To change the demo:**
1. Edit `demo/src/demo.ts` (behavior) or `demo/src/template.html` (layout and styles).
2. Run `make demo-html`.
3. Commit the regenerated `demo/horizon-demo.html` too. It stays one file you can double-click and share.

`make test` fails if `demo/horizon-demo.html` is out of date with its source, so you can't forget step 2.

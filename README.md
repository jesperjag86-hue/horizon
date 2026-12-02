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

## Run everything in Docker

Horizon, HIRO, HIPPO, HORSE and the mail handler each run in their own container. You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) and `make`. No Node, npm, Python or uv is needed.

```bash
make up       # builds and starts all containers
make logs     # follow the logs
make ps       # show the containers and their health
make down     # stop everything (data is kept in Docker volumes)
make reset    # stop everything and delete all data (asks first)
make help     # all commands, including Kubernetes
```

(`npm run docker:up` and the other `docker:*` scripts do the same, if you prefer npm.)

What `make up` does:
1. **First run only:** it creates `docker/.env` with fresh secrets, an admin password, the demo token, the hand-over token and an API key per app. That file is not in git.
2. **Frees the ports:** it stops the local demo (`npm run demo:start`) if it's running, because the containers use the same ports, 3000 and 8001–8004. Other programs on those ports are reported, not stopped.
3. **Starts everything:** it builds the images, runs Horizon's database step (`horizon-migrate`: migrations, admin and demo accounts, the apps' API keys), then starts the servers.
4. **Waits and reports:** it waits until every container is healthy, then prints the addresses and the admin login.

Then open http://localhost:3000, log in with one click, and press **Reset demo**. The containers run in demo mode by default (`DEMO_MODE=true` in `docker/.env`).

| Container | Address | Runs | Data volume |
|---|---|---|---|
| `horizon-migrate` | — | once, before Horizon: `prisma migrate deploy` + first-start data | `horizon-data` |
| `horizon` | http://localhost:3000 | `node server.js` (Next.js standalone) | `horizon-data` (database) |
| `hiro`, `hippo`, `horse` | http://localhost:8001 – 8003 | the Python app | `hiro-data`, `hippo-data`, `horse-data` |
| `mailhandler` | http://localhost:8004 | the Python app | `mail-data` (mailbox) |

How the containers fit together:
- **No npm at runtime:** Horizon's image holds only the self-contained Next.js server. Database changes are Prisma migrations in `prisma/migrations/`, applied by the separate migrate image.
- **Hand-over over HTTP:** the mail handler sends each PDF, with its mail note, to the app's `POST /inbox`, protected by `INBOX_TOKEN`. No volumes are shared between containers, exactly as in Kubernetes.
- **Non-root:** every container runs as a normal user. `/health` (apps) and `/api/health` (Horizon) are the health checks.
- **Addresses:** inside Docker the containers use service names (`http://horizon:3000`); the links you click use `localhost`.
- **Files:** [`Dockerfile`](Dockerfile) builds Horizon's two images, `ai-applications/*/Dockerfile` build the apps, and [`docker/docker-compose.yml`](docker/docker-compose.yml) ties them together.
- **Reading with Claude:** put `ANTHROPIC_API_KEY=…` and `DEMO_MODE=false` in `docker/.env`, then run `make up` again.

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

**Quick start.** Two commands:
```bash
npm run demo:setup    # one time: API keys, the apps' .env files, demo settings
npm run demo:start    # frees ports 3000 and 8001-8004 (stops whatever runs there, also an
                      # earlier demo:start), then starts Horizon, HIRO, HIPPO, HORSE and
                      # the fake mail handler; Ctrl+C stops them all
```
Then open http://localhost:3000, log in with one click, and press **Reset demo**. `npm run demo:setup -- --real` sets everything up without demo mode instead.

**What the setup does.** Horizon's `.env`:
```
DEMO_MODE=true
DEMO_AI_APPS=HIRO=http://localhost:8001,HIPPO=http://localhost:8002,HORSE=http://localhost:8003
DEMO_CONTROL_TOKEN=<a random secret>
```
In each AI app's `.env` (see [ai-applications/README.md](ai-applications/README.md)):
```
DEMO_MODE=true
DEMO_CONTROL_TOKEN=<the same secret>
HORIZON_API_KEY=<that app's key from Horizon's Admin page>
```
Start Horizon, the three apps and the mail handler, log in with one click, and press **Reset demo**. The starting mails arrive in the mailbox: two invoices, a policy, a renewal and one unclear mail. Each shows as **Running** in the mailbox for about 5 seconds; then the PDFs go to HIRO, HIPPO and HORSE, and the cards appear on the board. The unclear mail becomes a **MAIL** "Route mail" card. To see tasks turn red, use **Fast-forward 1 day** a few times.

Things to know:
- **Reset demo** deletes **all** tasks in Horizon and all data in the AI apps and the mail handler, then the starting mails arrive.
- **Fast-forward 1 day** really changes the tasks' dates in Horizon's database.
- **Turning demo mode off:** without `DEMO_MODE=true` the AI apps read PDFs for real (with Claude, or the dummy reader if no API key is set). They still only accept PDFs that came through the mailbox.
- **Never use demo mode in production.** Anyone could log in without a password. It is `false` in the `.env.example` files.
- For a demo with nothing to install, use the stand-alone `demo/horizon-demo.html`.

## How to run the application

### What you need
- **Node.js 20 or newer.** Check with `node -v`. Download it from https://nodejs.org if needed.
- A terminal, opened in this folder (`horizon`).

### First time only

**1. Install the packages**
```bash
npm install
```
If npm says some install scripts were blocked, run `npm install-scripts approve @prisma/client @prisma/engines esbuild prisma`, then `npm rebuild`.

**2. Create your settings file**
```bash
cp .env.example .env
```
Open `.env` and change two values:
- `AUTH_SECRET`: paste the output of `openssl rand -base64 32`
- `SEED_ADMIN_PASSWORD`: the password you want for the first admin account

**3. Create the database and the admin user**
```bash
npm run db:seed
```
This prints one API key per AI app (HIRO, HIPPO, HORSE). **Copy them now.** They are shown only this once. You can make new ones later on the Admin page.

To also create the demo accounts (for demo mode), run this instead:
```bash
npm run db:seed -- --demo
```

### Every time: start the board
```bash
npm run dev
```
Open **http://localhost:3000** and log in with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` from `.env`. Press `Ctrl+C` in the terminal to stop the board.

On the **Admin** page you can:
- create and deactivate employee accounts
- regenerate an AI app's API key. The new key is shown once, and the old key stops working at once.

### Try it with fake AI apps (optional)
Keep the board running and open a **second terminal**. Paste the keys from step 3:
```bash
HIRO_KEY=hz_hiro_... HIPPO_KEY=hz_hippo_... HORSE_KEY=hz_horse_... npm run simulate
```
New tasks appear on the board as orange, then turn green when the fake job finishes. The board refreshes every 30 seconds; reload the page to see changes at once. For the real HIRO, HIPPO and HORSE, see [Connecting an AI app](#connecting-an-ai-app) below.

### Run it as a production server
```bash
npm run build
npm start              # http://localhost:3000, or: npm start -- -p 8080
```
Make sure `.env` contains `AUTH_TRUST_HOST=true`; without it, login fails. See also [Production notes](#production-notes).

### Useful commands
| Command | What it does |
|---|---|
| `npm run dev` | Start the board in development mode |
| `npm run build` then `npm start` | Build and start the production server |
| `npm run db:seed` | Create the database, admin user and AI apps (safe to run again) |
| `npm run db:seed -- --demo` | Same, plus the demo accounts |
| `npm run db:studio` | Open a browser view of the database (useful to edit tasks by hand) |
| `npm run simulate` | Fake AI apps that send tasks to the board |
| `npm run build:demo` | Rebuild `demo/horizon-demo.html` after changing the demo or `lib/board.ts` |
| `npm test` | Run the automated tests |

### Troubleshooting
- **Port 3000 is already in use:** run `npm run dev -- -p 3001` and open http://localhost:3001.
- **Login fails with "server configuration" error:** `AUTH_SECRET` is missing from `.env`, or `AUTH_TRUST_HOST=true` is missing when using `npm start`.
- **Lost the API keys:** log in as admin, open **Admin**, and click **Regenerate API key** for that app.
- **Start over with an empty database:** stop the board, delete `prisma/dev.db`, and run `npm run db:seed` again. This deletes all tasks and users.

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

## Simulator

Fakes the three apps through the real API, so you can see tasks go from orange to green:

```bash
HIRO_KEY=... HIPPO_KEY=... HORSE_KEY=... npm run simulate
# optional: BOARD_URL=http://localhost:3000 COUNT=3
```

## Tests

```bash
npm test
```
The tests use a throwaway `prisma/test.db`. They cover the color rules (including the exact 3-day boundary) and the API.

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
prisma/schema.prisma, seed.ts    database
scripts/simulate.ts              fake AI apps
scripts/build-demo.ts            builds the single-file demo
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
2. Run `npm run build:demo`.
3. Commit the regenerated `demo/horizon-demo.html` too. It stays one file you can double-click and share.

`npm test` fails if `demo/horizon-demo.html` is out of date with its source, so you can't forget step 2.

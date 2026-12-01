# Horizon – AI Task Board

Employees log in and see the tasks produced by the AI applications **HIRO**, **HIPPO** and **HORSE**.

- **HIRO** reads incoming invoices.
- **HIPPO** reads insurance policies (underwriting lines), extracts the most important features and stores them in the administrative tool.
- **HORSE** compares an old and a new version of an insurance policy and reports the differences.

| Color | Meaning |
|---|---|
| 🟠 Orange | The AI app is still running the task |
| 🟢 Green | The task is ready for an employee |
| 🔴 Red | The task has been ready for **more than 3 days** and nobody has completed it |

Results are checked and stored in the AI app that made them, not in Horizon. Clicking a ready task opens that AI app's result page. When the employee stores the result there, the AI app tells Horizon, and the task moves to the **Completed** column, with who stored it and when. The column shows the 10 most recent; **See all completed →** opens the full history. A running task has no result yet, so clicking it opens Horizon's own task page. The board refreshes every 30 seconds.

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

## Demo mode (real app behaves like the demo)

Set `DEMO_MODE=true` in `.env` and start the app with `npm run dev`. The real application then works like `demo/horizon-demo.html`:
- **Log in as demo user** buttons on the login page (Anna Jensen, Peter Holm, Admin). There is no password, or use `demo` in the normal form.
- Clicking a ready task opens a pretend HIRO, HIPPO or HORSE result page with a **Store** button; storing moves the task to Completed.
- Built-in fake HIRO, HIPPO and HORSE create tasks by themselves. A message pops up at the bottom when a task starts or finishes, and the task page shows a live progress bar.
- **Demo controls** bar: Pause AI apps, New task now, Fast-forward 1 day, Reset demo.
- The board updates every second without blinking.

Things to know:
- **Reset demo** and `npm run db:seed -- --demo` delete **all** tasks in the database and restore the demo's starting board.
- **Fast-forward 1 day** really changes the tasks' dates in the database (it makes them one day older).
- The fake apps only touch their own tasks (`externalId` starting with `demo-`). Tasks sent by real AI apps through the API are never finished by the simulator.
- The demo accounts are created automatically the first time someone logs in with them.
- **Never set `DEMO_MODE=true` in production.** Anyone could log in without a password. It is `false` in `.env.example`.

Clicking a task opens its own page (`/tasks/<id>`) in both modes. It shows the task, its timeline, and the Process and Result sections that will show the AI app's steps and output once connected.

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

To start with the demo's example board (one overdue, two ready, two running and one completed task) plus the demo accounts, run this instead. It replaces all existing tasks:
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
| `npm run db:seed -- --demo` | Same, plus replace all tasks with the demo starting board |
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
app/demo/apps/                   pretend AI app result pages with a Store button (demo mode only)
app/api/v1/tasks/                REST API for the AI apps
lib/taskColor.ts                 the color rules
lib/board.ts                     board logic shared with the demo: labels, columns, sorting, time texts
lib/demoData.ts                  demo accounts, fake jobs and starting board, shared with the demo
lib/demoMode.ts, demoServer.ts   demo mode switch and the built-in fake AI apps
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

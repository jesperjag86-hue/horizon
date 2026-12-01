# Horizon – AI Task Board

Employees log in and see the tasks produced by the AI applications **HIRO**, **HIPPO** and **HORSE**.

| Color | Meaning |
|---|---|
| 🟠 Orange | The AI app is still running the task |
| 🟢 Green | The task is ready for an employee |
| 🔴 Red | The task has been ready for **more than 3 days** and nobody has completed it |

When an employee clicks **Mark complete**, the task leaves the board. You can still find it under **Completed**, and it can be reopened from there. The board refreshes every 30 seconds.

## Setup

```bash
npm install
cp .env.example .env        # then set AUTH_SECRET and SEED_ADMIN_PASSWORD
npm run db:seed             # creates the admin user + the 3 AI apps, prints their API keys
npm run db:seed -- --demo   # optional: also adds demo tasks (one of them overdue)
npm run dev                 # http://localhost:3000
```

Log in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. Under **Admin** you can:
- create and deactivate employee accounts
- regenerate an AI app's API key. The new key is shown once, and the old key stops working at once.

## Connecting an AI app

Each app sends its own API key: `Authorization: Bearer <key>`. The key decides which app (HIRO/HIPPO/HORSE) the task belongs to. `externalId` is the app's own job id.

**1. Job starts: create the task (orange)**
```bash
curl -X POST http://localhost:3000/api/v1/tasks \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"externalId":"job-123","title":"Screen candidates for Backend Developer","description":"42 CVs"}'
```

**2. Job finishes: mark it ready (green)**
```bash
curl -X PATCH http://localhost:3000/api/v1/tasks/job-123 \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","resultUrl":"https://hiro.internal/results/123"}'
```

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/tasks` | Create a task (`status` = `RUNNING` by default, or `READY`). Re-posting the same `externalId` updates the task instead of making a duplicate. |
| `PATCH` | `/api/v1/tasks/{externalId}` | Update `status`, `title`, `description` or `resultUrl` |
| `GET` | `/api/v1/tasks/{externalId}` | Read one task. `status: "DONE"` means an employee has completed it. |
| `GET` | `/api/v1/tasks` | List the app's open tasks |

Fields: `externalId` (required on create), `title` (required on create), `description`, `resultUrl` (link to the AI output), `status`.
Responses: `401` bad key, `400` invalid body, `404` unknown task, `409` task already completed by an employee.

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
app/page.tsx                     board (Overdue / Ready / Running columns)
app/login/page.tsx               login form
app/admin/                       users + API keys (admins only)
app/actions.ts                   login, logout, mark complete / reopen
app/api/v1/tasks/                REST API for the AI apps
lib/taskColor.ts                 the color rules
lib/apiKey.ts                    API key generation / hashing / lookup
auth.ts, auth.config.ts          Auth.js (email + password)
middleware.ts                    every page needs login, except /login and the API
prisma/schema.prisma, seed.ts    database
scripts/simulate.ts              fake AI apps
```

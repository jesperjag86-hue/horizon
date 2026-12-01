# Plan: connecting HIRO, HIPPO and HORSE to Horizon

**Status:** draft · **Owner:** _(to be filled in)_ · **Applies to:** HIRO, HIPPO, HORSE

## 1. Goal

Every PDF that HIRO, HIPPO or HORSE processes should appear on the Horizon board, so employees can see:

- which files the AI apps are working on right now (orange, **Running**)
- which results are ready for an employee to handle (green, **Ready**)
- which results have waited more than 3 days (red, **Overdue**)

To do this, each AI app tells Horizon when it **starts** a file and when it is **done**. Horizon does the rest: colors, the 3-day rule, the task page, and **Mark complete** for employees.

## 2. How it works

```
 AI app (HIRO / HIPPO / HORSE)                  Horizon
 ─────────────────────────────                  ───────
 1. picks up a PDF            ── POST /tasks ──▶  card appears in Running (orange)
                                                  shows: app + file name
 2. finishes the PDF          ── PATCH /tasks ─▶  card moves to Ready (green)
                                                  shows: file name + result
                                                  after 3 days unhandled: Overdue (red)
 3. (optional) checks status  ── GET /tasks ───▶  "DONE" = an employee completed it
```

Two calls per PDF are enough: one at the start and one at the end.

## 3. Shared rules for all three apps

### 3.1 Connection

| | |
|---|---|
| Base URL | `https://<horizon-host>/api/v1` (development: `http://localhost:3000/api/v1`) |
| Authentication | `Authorization: Bearer <API key>`. Each app has its own key. |
| Format | JSON, with `Content-Type: application/json` |

**API keys**
- An admin creates each key in Horizon under **Admin → AI applications → Regenerate API key**. The key is shown once.
- The key decides which app a task belongs to. HIRO's key can only create and see HIRO's tasks.
- Store the key in the app's secret store, never in code or logs.
- Regenerating a key stops the old key at once. Plan the switch with the app team.

### 3.2 Step 1: the app starts a PDF

```http
POST /api/v1/tasks
Authorization: Bearer <key>
Content-Type: application/json

{
  "externalId": "<the app's own job id>",
  "title": "<file name of the PDF>",
  "description": "<what the app is asked to do>",
  "status": "RUNNING"
}
```

Response: `201 Created` with the task. Horizon shows a card with the app name and the file name.

### 3.3 Step 2: the app is done

```http
PATCH /api/v1/tasks/<externalId>
Authorization: Bearer <key>
Content-Type: application/json

{
  "status": "READY",
  "result": "<short summary of what the app found>",
  "resultUrl": "<link to the full output>"
}
```

Response: `200 OK`. The card turns green and shows the result. The 3-day clock starts now.

If the app only finds out about a file when it is already done, it can skip step 1. In that case it sends one `POST` with `"status": "READY"` and the `result`.

### 3.4 Fields

| Field | Required | Max | What to send |
|---|---|---|---|
| `externalId` | yes (create) | 200 chars | The app's own unique id for this job. Used to update the task later. URL-encode it in the `PATCH`/`GET` path. |
| `title` | yes (create) | 300 chars | **The PDF file name**, for example `fjordtech_invoice_A-2209.pdf`. HORSE sends both files: `old.pdf vs new.pdf`. |
| `description` | no | 10,000 chars | What the app is asked to do. Shown on the task page. |
| `result` | at `READY` | 10,000 chars | What the app found, in 1–3 short sentences. Shown on the card and the task page. Send it **only when done**. |
| `resultUrl` | no | valid URL | A link to the full output, for example the record in the administrative tool. Shown as **Open result**. |
| `status` | no | — | `RUNNING` (default) or `READY`. Only employees can set a task to done. |

### 3.5 What employees see

- **While `RUNNING`:** only the app name and the file name. No result is shown, because none is known yet.
- **When `READY`:** the file name and the `result`, plus **Mark complete**. The task page also shows the `description` and an **Open result** link.
- **After 3 days in `READY` without an employee completing it:** the card turns red.

### 3.6 Writing a good `result`

- Keep it to 1–3 sentences. The card shows about three lines.
- Start with the outcome, then the action needed. Use the same phrase whenever action is needed: **"Needs a manual check."** or **"Needs an underwriter's check."**
- Include the key numbers an employee needs to decide: amounts, limits, changes.
- Put the full output behind `resultUrl`, not in `result`.
- **No sensitive personal data** (for example CPR numbers or health information). The text is visible to every logged-in employee.

### 3.7 Responses and error handling

| Code | Meaning | What the app should do |
|---|---|---|
| `201` | Task created | Continue |
| `200` | Task updated, or an existing `externalId` was posted again | Continue |
| `400` | Invalid body; `details` says which field | Fix the data. Do not retry unchanged. |
| `401` | Missing or wrong API key | Stop and alert. The key may have been regenerated. |
| `404` | No task with this `externalId` for this app | Send the `POST` first, then retry. |
| `409` | An employee has already completed the task | Stop. Do not change it. |
| `5xx` / network error | Horizon unavailable | Retry with backoff, for example after 5 s, 30 s, 2 min, then 10 min. |

**Safe retries:** posting the same `externalId` again updates the task instead of creating a duplicate. Re-sending the same `POST` or `PATCH` is therefore safe, and so is retrying after a timeout.

**Never block the PDF processing on Horizon.** If Horizon is down, the app finishes its work as usual and sends the calls later, for example from a small outbox or queue.

### 3.8 When the app fails to process a PDF

There is no "failed" status yet (see section 6). Until there is one, report a failure as a finished task with the reason as the result:

```json
{ "status": "READY", "result": "Could not read the PDF: the file is password protected. Needs a manual check." }
```

An employee then sees it in **Ready** and handles it by hand.

### 3.9 Checking whether an employee has handled a task (optional)

- `GET /api/v1/tasks/<externalId>` returns the task. `"status": "DONE"` and `completedAt` mean an employee has completed it.
- `GET /api/v1/tasks` lists the app's open (not completed) tasks.

## 4. Per application

### 4.1 HIRO: invoice reader

HIRO reads incoming invoice PDFs.

| Field | Value |
|---|---|
| `externalId` | HIRO's document or job id, for example `hiro-2026-000123` |
| `title` | The invoice PDF file name, for example `nordlys_office_invoice_4471.pdf` |
| `description` | For example "Read supplier, amount and due date." or "Read the invoice and match it to the purchase order." |
| `result` | For example "Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve." or "The amount does not match the purchase order. Needs a manual check." |
| `resultUrl` | Link to the invoice in the finance or ERP system |

**When to send:** `POST` when HIRO picks up the PDF; `PATCH` with `READY` when the data is read (and registered, if HIRO does that).

```bash
curl -X POST "$HORIZON/api/v1/tasks" \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"externalId":"hiro-2026-000123","title":"nordlys_office_invoice_4471.pdf","description":"Read supplier, amount and due date.","status":"RUNNING"}'

curl -X PATCH "$HORIZON/api/v1/tasks/hiro-2026-000123" \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","result":"Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve.","resultUrl":"https://erp.example/invoices/4471"}'
```

### 4.2 HIPPO: UW line reader for insurance policies

HIPPO reads insurance policy PDFs, extracts the most important features and stores them in the administrative tool.

| Field | Value |
|---|---|
| `externalId` | HIPPO's job id, for example `hippo-7781` |
| `title` | The policy PDF file name, for example `hansen_byg_property_policy_2026.pdf` |
| `description` | "Extract the key features and store them in the administrative tool." |
| `result` | What was extracted, and whether it was stored. For example "Sum insured, deductible and 12 coverage lines extracted and stored in the administrative tool." or "2 exclusions could not be matched to a known clause. Needs an underwriter's check." |
| `resultUrl` | Link to the policy record in the administrative tool |

**When to send:** `POST` when HIPPO picks up the PDF. Send `PATCH` with `READY` only **after** the features are stored in the administrative tool. If storing fails, say so in the `result`.

```bash
curl -X PATCH "$HORIZON/api/v1/tasks/hippo-7781" \
  -H "Authorization: Bearer $HIPPO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","result":"Sum insured, deductible and 12 coverage lines extracted and stored in the administrative tool.","resultUrl":"https://admin-tool.example/policies/HB-2026-01"}'
```

### 4.3 HORSE: compares an old and a new policy

HORSE compares two versions of an insurance policy and reports the differences.

| Field | Value |
|---|---|
| `externalId` | HORSE's job id, for example `horse-5520` |
| `title` | **Both** file names, old first: `hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf` |
| `description` | For example "Compare the 2025 and the 2026 policy." |
| `result` | The differences, most important first. For example "3 changes found: higher deductible, new flood exclusion, premium +8%." If there are none, say "No changes found." If something is unclear, end with "Needs an underwriter's check." |
| `resultUrl` | Link to the full comparison report |

```bash
curl -X POST "$HORIZON/api/v1/tasks" \
  -H "Authorization: Bearer $HORSE_KEY" -H "Content-Type: application/json" \
  -d '{"externalId":"horse-5520","title":"hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf","description":"Compare the 2025 and the 2026 policy.","status":"RUNNING"}'
```

## 5. Rollout plan

The same steps apply to each app. Suggested order: **HIRO → HIPPO → HORSE**, one app at a time, so issues found with the first one help the next.

| # | Step | Who | Done when |
|---|---|---|---|
| 1 | Agree on the production URL for Horizon and run it with `DEMO_MODE=false` | Horizon team | Horizon is reachable over HTTPS from the AI app's servers |
| 2 | Create the app's API key under **Admin** and hand it over securely | Horizon admin | The key is in the app's secret store |
| 3 | Implement step 1 (`POST` at start) and step 2 (`PATCH` at end) | App team | Both calls are in the app's code |
| 4 | Add retries, an outbox for when Horizon is down, and failure reporting (sections 3.7–3.8) | App team | Processing continues when Horizon is offline |
| 5 | Test against a test instance of Horizon with real-looking PDFs | App team + Horizon team | Cards appear orange, then green with a sensible result |
| 6 | Agree the wording of `result` with the employees who handle the tasks | App team + business | Employees can act on the card without opening the PDF |
| 7 | Go live, then watch the board and the app's error logs for the first week | App team | No `4xx` errors in the logs; no tasks stuck in Running |

### Checklist per app

- [ ] API key created and stored safely
- [ ] `POST` sent when a PDF is picked up (`title` = file name)
- [ ] `PATCH` with `READY` and `result` sent when done
- [ ] `result` is short, starts with the outcome, and says when a manual check is needed
- [ ] `resultUrl` points to the full output
- [ ] Failures reported as `READY` with the reason (section 3.8)
- [ ] Retries with backoff; `400`, `401` and `409` are not retried blindly
- [ ] PDF processing does not wait for Horizon
- [ ] Tested end to end on a test instance

## 6. Open questions and possible extensions

These are **not built yet**. Decide them before or during the rollout:

1. **Failed status:** should Horizon get its own `FAILED` status and color, instead of reporting failures as `READY` (section 3.8)?
2. **Process steps:** the task page has a **Process** section, which currently shows "Coming soon". The apps could send their steps, for example "PDF received → text read → 14 fields found → stored". That needs a new field or endpoint, for example `POST /api/v1/tasks/<externalId>/steps`.
3. **Stuck tasks:** should a task that has been `RUNNING` for too long (for example over 1 hour) be flagged?
4. **Linking the files:** should the card link to the PDF itself, besides `resultUrl`?
5. **Routing:** should tasks go to specific teams? For example, HIRO tasks to finance, and HIPPO and HORSE tasks to underwriting.
6. **Retention:** how long should completed tasks stay in Horizon?
7. **Production setup:** hosting, backups, and whether SQLite is enough or PostgreSQL is needed.

## 7. Trying it out without the real apps

- **Real app with fake AI apps:** set `DEMO_MODE=true` (development only) and run `npm run dev`. See the main README.
- **Real API with a simulator:** run `npm run simulate` with the three API keys. It sends real `POST`/`PATCH` calls, exactly like the plan above.
- **Stand-alone demo:** `demo/horizon-demo.html`, plus the walkthrough video `demo/horizon-demo-walkthrough.mp4`.

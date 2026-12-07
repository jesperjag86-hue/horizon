# Plan: connecting HIRO, HIPPO and HORSE to Horizon

**Status:** draft · **Owner:** _(to be filled in)_ · **Applies to:** HIRO, HIPPO, HORSE

## 1. Goal

Every PDF that HIRO, HIPPO or HORSE processes should appear on the Horizon board, so employees can see:

- which files have arrived and wait to be read (**Staging**)
- which files the AI apps are working on right now (**Running**)
- which results are ready for an employee to check and store (**Ready**)
- which results have waited more than 3 days (**Overdue**)
- which results have been stored (the **Completed** tab)

(Before Staging, the mail handler's own columns show each mail: **Mailbox**, **Processing** and, when it can't route a mail, **Failure**. See the [mail handler plan](mail-handler-plan.md).)

**Horizon is the overview; the work happens in the AI apps.** Each result is checked and stored in the AI app that produced it, not in Horizon. Clicking a task in Horizon takes the employee to that AI app's result page. When the employee stores the result there, the AI app tells Horizon, and the task moves to **Completed**.

## 2. How it works

```
 AI app (HIRO / HIPPO / HORSE)                     Horizon
 ─────────────────────────────                     ───────
 1. picks up a PDF            ── POST  status STAGED ──▶  card in Staging
                                                          shows: app + file name
    starts reading it         ── PATCH status RUNNING ─▶  card in Running
 2. finishes the PDF          ── PATCH status READY ───▶  card in Ready
                                 + result + resultUrl     shows: file name + result
                                                          after 3 days: Overdue

 3. employee clicks the card in Horizon  ◀── opens resultUrl (the AI app's result page)

 4. employee stores the result
    in the AI app             ── PATCH status DONE ────▶  Completed tab
                                 + completedBy            "Completed … by Anna Jensen"
```

Four calls per PDF: when the PDF **arrives**, when reading **starts**, when it is **done**, and when the employee has **stored** the result. (An app that starts reading at once may skip the first and `POST` with `"status": "RUNNING"`.)

## 3. Shared rules for all three apps

### 3.1 Connection

| | |
|---|---|
| Base URL | `https://<horizon-host>/api/v1` (development: `http://localhost:3000/api/v1`) |
| Authentication | `Authorization: Bearer <API key>`. Each app has its own key. |
| Format | JSON, with `Content-Type: application/json` |

**API keys**
- An admin creates each key in Horizon under **Admin → AI applications → Regenerate API key**. The key is shown once.
- The key decides which app a task belongs to. HIRO's key can only create, see and change HIRO's tasks.
- Store the key in the app's secret store, never in code or logs.
- Regenerating a key stops the old key at once. Plan the switch with the app team.

### 3.2 What each AI app must have

1. **A result page per task**, at a stable URL, for example `https://hiro.example/results/<job id>`. It shows the PDF, the result, and a **Store** action. Employees reach it by clicking the task in Horizon.
2. **A Store action** on that page. It stores the result where it belongs, for example in the finance system or the administrative tool, and then calls Horizon (step 3).
3. **Login for employees.** Horizon only links to the page; the AI app decides who may open it and store results.

### 3.3 Step 1: the app starts a PDF

```http
POST /api/v1/tasks
Authorization: Bearer <key>
Content-Type: application/json

{
  "externalId": "<the app's own job id>",
  "title": "<file name of the PDF>",
  "description": "<what the app is asked to do>",
  "status": "STAGED"
}
```

Response: `201 Created`. Horizon shows a card in **Staging** with the app name and the file name. When reading starts, the app sends `PATCH /api/v1/tasks/<externalId>` with `{"status": "RUNNING"}` and the card moves to **Running**.

### 3.4 Step 2: the app is done

```http
PATCH /api/v1/tasks/<externalId>
Authorization: Bearer <key>
Content-Type: application/json

{
  "status": "READY",
  "result": "<short summary of what the app found>",
  "resultUrl": "<the AI app's result page for this task>"
}
```

Response: `200 OK`. The card moves to **Ready** and shows the result. Clicking it opens `resultUrl`. The 3-day clock starts now.

If the app only finds out about a file when it is already done, it can skip step 1. In that case it sends one `POST` with `"status": "READY"`, the `result` and the `resultUrl`.

### 3.5 Step 3: the employee has stored the result

When the employee presses **Store** in the AI app and the result is stored, the AI app sends:

```http
PATCH /api/v1/tasks/<externalId>
Authorization: Bearer <key>
Content-Type: application/json

{
  "status": "DONE",
  "completedBy": "<the employee's email, or their name>"
}
```

Response: `200 OK`. The task moves to **Completed** in Horizon, showing who stored it and when.

- `completedBy` is optional, but recommended. If it is the email of a Horizon user, Horizon links the task to that user; otherwise it shows the text as the name.
- Send this **after** the result is actually stored, not when the button is pressed.
- `DONE` is refused with `409` while the task is still `STAGED` or `RUNNING`: send `READY` with the result first.
- Horizon has no "Mark complete" button: a task is only completed by its AI app.

### 3.6 Fields

| Field | When | Max | What to send |
|---|---|---|---|
| `externalId` | create (required) | 200 chars | The app's own unique id for this job. Used to update the task later. URL-encode it in the `PATCH`/`GET` path. |
| `title` | create (required) | 300 chars | **The PDF file name**, for example `fjordtech_invoice_A-2209.pdf`. HORSE sends both files: `old.pdf vs new.pdf`. |
| `description` | create | 10,000 chars | What the app is asked to do. Shown on Horizon's task page. |
| `shortId` | response | 4 chars | Set by Horizon: the task id employees see on the card, like `by6f`. Show it in the AI app too, so a task can be found in Horizon (search box, or `/t/by6f`). |
| `mailTask` | create | 200 chars | The mail handler's task for the mail the PDF came from: `mail-<mail_id>` (the `mail_id` is in the note that comes with the PDF). The task takes over that card, so every task starts in the Mailbox. |
| `status` | create / update | — | `STAGED` (the PDF has arrived), `RUNNING` (default), `READY`, or `DONE` (update only; the result is stored). The mail handler also uses `RECEIVED`, `PROCESSING` and `FAILED`. |
| `result` | with `READY` | 10,000 chars | What the app found, in 1–3 short sentences. Shown on the card. Send it **only when done**. |
| `resultUrl` | with `READY` | valid URL | **The AI app's result page for this task**, where the employee checks and stores it. Clicking the task in Horizon opens this page. |
| `completedBy` | with `DONE` | 200 chars | The email (preferred) or name of the employee who stored the result. |

### 3.7 What employees see in Horizon

- **`STAGED` / `RUNNING`:** only the app name, the file name and how long it has been waiting or reading. Clicking it shows Horizon's own task page, because there is no result yet.
- **`READY`:** the file name, the `result`, and an **Open in HIRO ↗** button (with the app's name). Clicking the card or the button opens `resultUrl` in a new tab.
- **After 3 days in `READY` without being stored:** the card moves to **Overdue**.
- **`DONE`:** the task moves to the **Completed** tab with "Completed … by <name>", and a **View in HIRO ↗** button.

### 3.8 Writing a good `result`

- Keep it to 1–3 sentences. The card shows about three lines.
- Start with the outcome, then the action needed. Use the same phrase whenever action is needed: **"Needs a manual check."** or **"Needs an underwriter's check."**
- Include the key numbers an employee needs to decide: amounts, limits, changes.
- Put the full details on the result page (`resultUrl`), not in `result`.
- **No sensitive personal data** (for example CPR numbers or health information). The text is visible to every logged-in Horizon user.

### 3.9 Responses and error handling

| Code | Meaning | What the app should do |
|---|---|---|
| `201` | Task created | Continue |
| `200` | Task updated, or an existing `externalId` was posted again | Continue |
| `400` | Invalid body; `details` says which field. Also sent when `completedBy` comes without `DONE`. | Fix the data. Do not retry unchanged. |
| `401` | Missing or wrong API key | Stop and alert. The key may have been regenerated. |
| `404` | No task with this `externalId` for this app | Send the `POST` first, then retry. |
| `409` | The task is already completed, or `DONE` was sent while it is still running | Stop. For an already completed task there is nothing left to do. |
| `5xx` / network error | Horizon unavailable | Retry with backoff, for example after 5 s, 15 s, 30 s, then every minute. |

**Safe retries:** posting the same `externalId` again updates the task instead of creating a duplicate. Re-sending the same call is safe, and so is retrying after a timeout. A repeated `DONE` gets `409`, which the app can treat as success.

**Never block the work on Horizon.** If Horizon is down, the AI app still processes PDFs and still lets employees store results. It sends the calls later, for example from a small outbox or queue.

### 3.10 When the app fails to process a PDF

There is no "failed" status yet (see section 6). Until there is one:

1. Report the failure as a finished task with the reason as the result:
   ```json
   { "status": "READY", "result": "Could not read the PDF: the file is password protected. Needs a manual check.", "resultUrl": "https://hiro.example/results/123" }
   ```
2. The result page in the AI app shows the problem. Once the employee has handled it, for example by entering the data by hand, the app sends `DONE` as usual.

### 3.11 Reading tasks (optional)

- `GET /api/v1/tasks/<externalId>` returns one task, including `status`, `completedAt` and `completedBy`.
- `GET /api/v1/tasks` lists the app's open (not completed) tasks. It is useful to check for tasks the app has forgotten to update.

## 4. Per application

### 4.1 HIRO: invoice reader

HIRO reads incoming invoice PDFs. The employee checks the data in HIRO and stores it in the finance system.

| Field | Value |
|---|---|
| `externalId` | HIRO's document or job id, for example `hiro-2026-000123` |
| `title` | The invoice PDF file name, for example `nordlys_office_invoice_4471.pdf` |
| `description` | For example "Read supplier, amount and due date." or "Read the invoice and match it to the purchase order." |
| `result` | For example "Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve." or "The amount does not match the purchase order. Needs a manual check." |
| `resultUrl` | HIRO's result page for this invoice |
| Store in HIRO | Stores the invoice data in the finance system, then sends `DONE` |

```bash
curl -X POST "$HORIZON/api/v1/tasks" \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"externalId":"hiro-2026-000123","title":"nordlys_office_invoice_4471.pdf","description":"Read supplier, amount and due date.","status":"RUNNING"}'

curl -X PATCH "$HORIZON/api/v1/tasks/hiro-2026-000123" \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","result":"Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve.","resultUrl":"https://hiro.example/results/hiro-2026-000123"}'

# after the employee pressed "Store" in HIRO and the data is in the finance system:
curl -X PATCH "$HORIZON/api/v1/tasks/hiro-2026-000123" \
  -H "Authorization: Bearer $HIRO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"DONE","completedBy":"anna.jensen@example.com"}'
```

### 4.2 HIPPO: UW line reader for insurance policies

HIPPO reads insurance policy PDFs and extracts the most important features. The employee checks them in HIPPO and stores them in the administrative tool.

| Field | Value |
|---|---|
| `externalId` | HIPPO's job id, for example `hippo-7781` |
| `title` | The policy PDF file name, for example `hansen_byg_property_policy_2026.pdf` |
| `description` | "Extract the key features and store them in the administrative tool." |
| `result` | What was extracted. For example "Sum insured, deductible and 12 coverage lines extracted. Ready to store in the administrative tool." or "2 exclusions could not be matched to a known clause. Needs an underwriter's check." |
| `resultUrl` | HIPPO's result page for this policy |
| Store in HIPPO | Stores the features in the administrative tool, then sends `DONE` |

```bash
curl -X PATCH "$HORIZON/api/v1/tasks/hippo-7781" \
  -H "Authorization: Bearer $HIPPO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"READY","result":"Sum insured, deductible and 12 coverage lines extracted. Ready to store in the administrative tool.","resultUrl":"https://hippo.example/results/hippo-7781"}'
```

### 4.3 HORSE: compares an old and a new policy

HORSE compares two versions of an insurance policy and reports the differences. The employee checks the comparison in HORSE and stores it on the policy.

| Field | Value |
|---|---|
| `externalId` | HORSE's job id, for example `horse-5520` |
| `title` | **Both** file names, old first: `hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf` |
| `description` | For example "Compare the 2025 and the 2026 policy." |
| `result` | The differences, most important first. For example "3 changes found: higher deductible, new flood exclusion, premium +8%." If there are none, say "No changes found." If something is unclear, end with "Needs an underwriter's check." |
| `resultUrl` | HORSE's comparison page |
| Store in HORSE | Stores the comparison on the policy, then sends `DONE` |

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
| 3 | Make sure the app has a result page per task with a **Store** action, and employee login (section 3.2) | App team | An employee can open a result by URL and store it |
| 4 | Implement step 1 (`POST` at start) and step 2 (`PATCH READY` with `result` and `resultUrl`) | App team | Cards appear in Horizon and link to the app |
| 5 | Implement step 3 (`PATCH DONE` after storing, with `completedBy`) | App team | Storing in the app moves the card to Completed |
| 6 | Add retries, an outbox for when Horizon is down, and failure reporting (sections 3.9–3.10) | App team | The app keeps working when Horizon is offline |
| 7 | Test the whole flow on a test instance of Horizon with real-looking PDFs | App team + Horizon team | Orange → green → click → store → Completed works |
| 8 | Agree the wording of `result` with the employees who handle the tasks | App team + business | Employees can tell from the card what needs attention |
| 9 | Go live, then watch the board and the app's error logs for the first week | App team | No `4xx` errors; no tasks stuck in Running or Ready |

### Checklist per app

- [ ] API key created and stored safely
- [ ] Result page per task with a **Store** action and employee login
- [ ] `POST` sent when a PDF is picked up (`title` = file name)
- [ ] `PATCH` `READY` sent when done, with `result` and `resultUrl` (the result page)
- [ ] `PATCH` `DONE` sent after the result is stored, with `completedBy`
- [ ] `result` is short, starts with the outcome, and says when a manual check is needed
- [ ] Failures reported as `READY` with the reason; the employee handles them in the app (section 3.10)
- [ ] Retries with backoff; `400` and `401` are not retried blindly; `409` on `DONE` is treated as done
- [ ] The app does not wait for Horizon
- [ ] Tested end to end on a test instance

## 6. Open questions and possible extensions

These are **not built yet**. Decide them before or during the rollout:

1. **Failed status:** should Horizon get its own `FAILED` status and color, instead of reporting failures as `READY` (section 3.10)?
2. **Rejected results:** what if an employee decides a result should *not* be stored, for example because the PDF was sent by mistake? Should the AI app then send `DONE` with a note, or should there be a separate status?
3. **One login:** should Horizon and the three AI apps share a single sign-on, so clicking a task does not ask the employee to log in again?
4. **Process steps:** Horizon's task page has a **Process** section ("Coming soon"). The apps could send their steps, for example "PDF received → text read → 14 fields found". That needs a new field or endpoint.
5. **Stuck tasks:** should a task that has been `RUNNING` for too long (for example over 1 hour) be flagged?
6. **Routing:** should tasks go to specific teams? For example, HIRO tasks to finance, and HIPPO and HORSE tasks to underwriting.
7. **Retention:** how long should completed tasks stay in Horizon?
8. **Production setup:** hosting, backups, and whether SQLite is enough or PostgreSQL is needed.

## 7. Reference implementation

The repository has a working implementation of this plan for all three apps in [`ai-applications/`](../../ai-applications/README.md):
- **Integration:** the outbox with retries, the three calls, the result page with Store, and failure reporting.
- **Reading:** Claude reads the PDFs.

App teams can use it as a starting point, or as a reference for their own systems.

## 8. Trying it out without the real apps

- **Demo mode:** run Horizon, the three AI apps and the mail handler with `DEMO_MODE=true` (development only). All PDFs come through the mail handler, and the apps read them with the dummy reader, so the whole flow runs exactly as above, with dummy data. See the main README.

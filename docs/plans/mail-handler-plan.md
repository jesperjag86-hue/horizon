# Plan: mail handler — from email to the right AI app, automatically

**Status:** to do · **Owner:** _(to be filled in)_ · **Builds on:** [ai-app-integration-plan.md](ai-app-integration-plan.md)

## 1. Goal

Today a PDF only reaches HIRO, HIPPO or HORSE when someone, or something, drops it into the app's inbox folder. In practice most invoices and policies arrive **by email**.

The **mail handler** closes that gap. It reads the incoming mail, works out which AI app each attachment belongs to, and hands it to that app. From then on, everything up to the result runs by itself.

**A human is then needed in one step only: validation.** The employee sees the result in Horizon, opens it in the AI app, checks it, and stores it.

```
 Before:  email ─▶ [human sorts and forwards] ─▶ AI app reads ─▶ [human validates and stores]
 After:   email ─▶  mail handler routes       ─▶ AI app reads ─▶ [human validates and stores]
```

## 2. How it works

```
 mailbox(es)               mail handler                          AI apps                Horizon
 ───────────               ────────────                          ───────                ───────
 invoices@ ─┐   1. fetch new mail
 policies@ ─┼─▶ 2. keep the PDF attachments
 ai@      ──┘   3. decide: HIRO, HIPPO, HORSE, or unsure
                4. hand the PDF(s) to that app's inbox ──▶ reads them ──▶ POST/PATCH ──▶ card: running → ready
                5. unsure or not allowed → "needs routing"                                ──▶ card for a human
                6. file the mail (processed / needs routing / rejected)
                                                                       employee validates in the AI app
                                                                       ──▶ Store ──▶ DONE ──▶ Completed
```

The mail handler is a **separate service**, like the AI apps. It has its own settings and database, and is deployed on its own. It doesn't read the PDFs' content to produce results; it only decides where they go.

## 3. Routing: which AI app gets the mail

The rules are applied in order, and the first match wins.

| # | Rule | Example | Goes to |
|---|---|---|---|
| 1 | **Receiving address** | Mail sent to `invoices@…` | HIRO |
| | | Mail sent to `policies@…` | HIPPO, or HORSE if it has two policy PDFs (rule 3) |
| 2 | **Known sender** | A supplier on the invoice list; an insurer or broker | HIRO for suppliers; policies as in rule 3 |
| 3 | **Two policy PDFs, or "renewal" / "comparison" in the subject** | `…_2025.pdf` + `…_2026.pdf` | **HORSE**, old one first (same order rule as HORSE's inbox: `old`/`new` in the name, else sorted by name) |
| 4 | **Keywords** in subject or file name | "faktura", "invoice", "kreditnota" → HIRO; "police", "policy", "forsikring" → HIPPO | as named |
| 5 | **AI classification** (Claude reads the subject, the mail text and page 1) | Nothing above matched | the app Claude picks, **only if it is confident** |
| 6 | **Still unsure** | — | **"Needs routing"**: a human picks the app (section 5) |

Each mail can lead to **several tasks**. For example, a mail with three invoices becomes three HIRO tasks. HORSE gets its two PDFs as **one** task.

The rules (addresses, sender lists, keywords) live in a settings file, so the business can change them without a code change.

## 4. Handing over to the AI app

The AI apps already pick up PDFs from their inbox folder (HORSE: a folder with two PDFs). The mail handler uses exactly that, with nothing new needed in the apps:

- **First version:** the mail handler writes the PDF(s) into the app's inbox folder, on a shared volume. It writes under a temporary name and renames the file when done, so the app never reads half a file.
- **When the services run in separate containers:** the AI apps have an upload endpoint (`POST /inbox`, protected with a token), and the mail handler sends the PDF over HTTP instead. *(Built; used by Docker Compose.)*

**Tracing back to the mail.** The mail handler records which mail and attachment each task came from. Then an employee can find the original mail from the result page, and a task can be traced to its mail. This needs a small addition to the AI apps: a "source" note that comes with the file, shown on the result page and sent to Horizon in the task `description`.

## 5. When the mail handler is unsure

The mail handler must never guess. Mails it can't route with confidence become a task for a person:

- Every mail is a task in Horizon from the moment it arrives, sent as its own app, `MAIL`, with an API key like the AI apps: **Mailbox** (`RECEIVED`), **Processing** (`PROCESSING`), then `DONE` when routed (the AI apps' cards take over), or **Failure** (`FAILED`) when it needs routing or was rejected. The card shows the subject and the sender. *(Built in the development version.)*
- Clicking it opens the mail handler's page for that mail. There, the employee chooses **HIRO**, **HIPPO** or **HORSE**, or marks the mail as not relevant. The mail handler then forwards it and sends `DONE` to Horizon.
- Every choice made by hand is logged. Recurring cases become new rules in section 3, so the share of "needs routing" goes down over time.

So humans appear in exactly two places: **validation** (always) and **routing** (only when the mail handler is unsure).

## 6. Safety

- **Allowed senders:** only mail from known domains or addresses is processed. Anything else goes to "rejected" and is reported.
- **Attachments:** only PDFs are forwarded, with a size limit (the AI apps accept up to 30 MB). Encrypted, damaged or other attachments are not forwarded: the AI app would report them as "Needs a manual check" anyway, so the mail handler marks them right away. Attachments are virus-scanned before anything is written to an inbox.
- **Personal data:** the mail handler stores as little as possible: who sent it, the subject, the attachment names, and where each one went. Mail bodies aren't copied into Horizon, and mails are deleted after an agreed period.
- **Mailbox access:** use a service account with read and move rights only, preferably through Microsoft Graph or Gmail API with OAuth, not a password.

## 7. To do

1. **Agree on the mailboxes:** one per type (`invoices@`, `policies@`) or one shared (`ai@`)? Separate mailboxes make routing almost free.
2. **Build the mail handler service**, separate from the AI apps:
   - fetching mail
   - saving attachments
   - the routing rules from section 3
   - handing over to the inboxes
   - filing the processed mail
3. **Routing settings:** a settings file with addresses, sender lists and keywords.
4. **"Needs routing":**
   - a `MAIL` app in Horizon (API key under **Admin**)
   - the mail handler's page for choosing the app
   - the `DONE` call when routed
5. **Source tracing in the AI apps:** show "received by mail from … on …" on the result page.
6. **AI classification (rule 5):** Claude decides only when the rules don't match, and only when confident; otherwise the mail goes to "needs routing".
7. **Safety (section 6):** allowed senders, virus scan, size limit, retention.
8. **Demo mode:** in demo mode, the mail handler reads sample mails from a folder instead of a mailbox, so the whole chain can be shown without a real mailbox.
9. **Measure:**
   - the share of mails routed automatically
   - how often a human changes the routing
   - the time from mail received to result ready
10. **Roll out:** HIRO and invoices first, then HIPPO and HORSE.

## 8. Built: the mail router

The mail handler is the separate **mailhandler** project (`MAILHANDLER_PROJECT_DIR`; default `../mailhandler`). `make up` and `make dev` build and start it as the `mailhandler` container. It replaced the fake development handler that was in `ai-applications/mailhandler/`. It covers:
- **Mailbox:** Outlook-style `.eml` files in the project's `data/mailbox/Inbox`, with flags, categories and read state like Outlook. A mail is flagged while it is in progress and filed in `Inbox/Processed/<Topic>` when it is done.
- **Classification (step 6):** Gemini reads the mail and its PDFs (parsed locally with LiteParse) and picks Invoice, New policy, Compare policy, Q&A or Other. Below the minimum confidence, the topic is Other. Without a key, keyword rules decide.
- **Hand-over:** to the apps' `POST /inbox`, with the mail note (source tracing, step 5). Every target app must answer its health check first, so a mail is never half delivered. HORSE gets its two PDFs as one task, old first.
- **Horizon:** a `MAIL` card per mail (Mailbox, Processing); the app takes the card over. Other, or a failed hand-over, puts the card in **Failure** with the reason.
- **Demo mode:** Horizon's demo controls reach it: **Reset demo** routes the demo mails in `data/demo_mails` again (section 7, step 8).

Still to do for the real version:
- real mailboxes through Microsoft Graph (step 1)
- a "Needs routing" page where a person picks the app with one click (step 4). Today the person forwards the mail in Outlook.
- allowed senders, virus scan and retention (step 7)
- the routing numbers for step 9

## 9. Open questions

1. Which mail system do you use (Microsoft 365, Google Workspace, other), and can a service account be created?
2. How many mails a day per type? This decides how often the mailbox is checked.
3. Should the sender get an automatic reply ("received, being processed")?
4. What about attachments that aren't PDFs, for example scans as images, or Word files: convert them, or always send them to a human?
5. How long may mails and attachments be kept?
6. Are there mails that must **never** go through AI, for example certain customers or sensitive cases?

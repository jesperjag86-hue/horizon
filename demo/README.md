# Horizon Demo – How to run it

`horizon-demo.html` is a stand-alone dummy version of the Horizon task board. It runs entirely in your web browser:

- no installation, Node.js, database or server
- no internet connection needed
- fake versions of **HIRO**, **HIPPO** and **HORSE** create tasks by themselves

Use it to show colleagues or managers how the board works before the real AI applications are connected.

---

## 1. Open the demo

**Mac**
1. Open Finder and go to the `horizon/demo` folder.
2. Double-click `horizon-demo.html`. It opens in your default browser.
   - If it opens in another app, right-click the file and choose **Open With → Safari** (or Chrome, Edge or Firefox).

**Windows**
1. Open File Explorer and go to the `horizon\demo` folder.
2. Double-click `horizon-demo.html`.
   - If it opens in another app, right-click it and choose **Open with → Microsoft Edge** (or Chrome or Firefox).

**From the terminal (Mac)**
```bash
open demo/horizon-demo.html
```

Any modern browser works: Chrome, Edge, Firefox or Safari.

---

## 2. Log in

The quickest way in: click the green **Log in as demo user** button. You are logged in as Anna Jensen at once, with no password needed. Below it, **Peter Holm** and **Admin** log you in as those users in the same way.

You can also use the normal form. It is already filled in, so **Sign in** works straight away.

| Email | Password | Shown as |
|---|---|---|
| `anna@horizon.demo` | `demo` | Anna Jensen |
| `peter@horizon.demo` | `demo` | Peter Holm |
| `admin@horizon.demo` | `demo` | Admin |

All accounts see the same board. The name is used when a task is marked complete ("Completed … by Anna Jensen"). Any other email or password shows **"Wrong email or password."**

To switch user, click **Sign out** in the top right corner.

---

## 3. Understand the board

The board has four columns. The most urgent column is on the left. In the first three, the task that has waited longest is on top; in **Completed**, the most recently completed task is on top.

| Column | Color | Meaning |
|---|---|---|
| **Overdue** | 🔴 Red | The task has been ready for **more than 3 days** and nobody has completed it |
| **Ready** | 🟢 Green | The AI has finished; an employee should handle the task |
| **Running** | 🟠 Orange | The AI app is still processing. The card shows just the app and the file name |
| **Completed** | ⚪ Grey | An employee has handled the task. The card shows who and when |

Each card shows:
- the AI app that produced the task (**HIRO**, **HIPPO** or **HORSE**)
- the name of the file the AI app works on (HORSE compares two files, so it shows both)
- once the task is done: its **Result**, and when it became ready or was completed

While a task is running, the card shows only the AI app and the file name.
- its age: "Started 20 s ago", "Ready 2 h ago" or "Ready 4 days ago"
- an **Open in HIRO ↗** button (with the app's name) on ready and overdue tasks, and **View in HIRO ↗** on completed ones

When you first open the demo, the board has these starting tasks:
- 1 red: `fjordtech_invoice_A-2209.pdf` (HIRO, ready 4 days ago)
- 2 green: `hansen_byg_property_policy_2026.pdf` (HIPPO) and `hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf` (HORSE)
- 2 orange: tasks that finish within about 20 seconds
- 1 already completed by Peter Holm, in the **Completed** column

---

## 4. Things to try

**Watch the AI apps work**
Just wait. About every 12 seconds, one of the apps starts a new task, and a message appears at the bottom of the screen (for example "HIRO started: nordlys_office_invoice_4471.pdf"). The card appears in **Running** with just the app and the file name. After 8 to 22 seconds it moves to **Ready** and shows the result.

**Open a ready task in its AI app and store the result**
Results are checked and stored in the AI app that made them, not in Horizon. Click a green or red card (or its **Open in … ↗** button). You are taken to that AI app's result page, here a pretend HIRO, HIPPO or HORSE page in the app's own color. It shows the file, the task and the result, plus a button such as **Store in the finance system** (HIRO), **Store in the administrative tool** (HIPPO) or **Store the comparison on the policy** (HORSE).

Click the store button. The page says **✓ Stored**, and the task moves to the top of Horizon's **Completed** column with "Completed just now by Anna Jensen". Click **← Back to Horizon** to return to the board.

Horizon itself has no "complete" button: a task is completed only by storing its result in the AI app.

**Open a running task**
A running task has no result yet, so clicking it opens Horizon's own task page instead. It shows:
- the task text, the AI app, the status, and when it was started
- **Process**: a live progress bar. The AI app's actual steps will be shown here when the real AI applications are connected
- **Result**: "Not ready yet" until the AI app has finished

Click **← Back to board** or use the browser's back button to return.

**Filter by AI app**
Click **HIRO**, **HIPPO** or **HORSE** to see only that app's tasks. Click **All apps** to see everything again.

**See a task turn red**
The 3-day rule would normally take 3 days to see. Click **Fast-forward 1 day** in the yellow *Demo controls* bar to move the demo clock forward:
- HORSE's `hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf` was ready 1 day ago. Click **Fast-forward 1 day** twice and it becomes red.
- The bar shows how far you have moved the clock: "Demo clock: +2 day(s)".

### Demo controls

| Button | What it does |
|---|---|
| **Pause AI apps** | Stops new tasks, and running tasks stop finishing. Click **Resume AI apps** to continue. Useful while you explain something. |
| **New task now** | Makes one of the AI apps start a task immediately |
| **Fast-forward 1 day** | Moves the demo clock forward one day (ready tasks get older; running tasks are not affected) |
| **Reset demo** | Puts the board back to the starting tasks and the normal clock |

---

## 5. A 3-minute presentation script

1. **Open the demo and sign in** as Anna. *"Every employee logs in and sees the same board."*
2. **Explain the colors** using the columns. *"Orange means the AI is still working, green means ready for us, red means it has waited more than 3 days."*
3. **Wait for a new task** or click **New task now**. *"HIRO, HIPPO and HORSE send tasks automatically; nobody has to type them in."* Watch it go from orange to green.
4. **Click a green task** to open it in its AI app, then click the store button. *"We check and store the result in the AI app itself. Then Horizon moves it to Completed, so we can see who did what."* Click **← Back to Horizon** and point at Anna's name on the card.
5. **Click Fast-forward 1 day** twice. *"If nobody acts, the task turns red after 3 days, so nothing gets forgotten."*
6. **Filter by HIPPO.** *"Each team can focus on the app that is relevant to them."*
7. **Click Reset demo** when you are done, so the next person starts fresh.

---

## 6. Good to know

- **Your changes are stored in your browser only.** Closing and reopening the file keeps your tasks and login. Other people who open the file get their own separate copy.
- **Nothing is sent anywhere.** The demo does not contact any server; all data is fake.
- **The fake AI apps only run while the page is open.** If you close the tab, they pause; time-based colors (red) still update when you come back.
- **The board stops adding tasks at 14 open tasks**, so it stays readable. Complete some tasks and new ones start arriving again.

### Sharing the demo
Send the single file `horizon-demo.html` (for example by e-mail or Teams). The receiver just double-clicks it. No other files are needed.

### Troubleshooting

| Problem | Solution |
|---|---|
| The page is blank or shows code | Open it in a browser (see step 1), not in a text editor |
| Nothing new happens | Check whether the button says **Resume AI apps**; if so, click it. Otherwise you may have 14 open tasks; complete a few. |
| The board looks strange after experimenting | Click **Reset demo** |
| You want a completely clean start, including logout | Click **Reset demo**, then **Sign out**. Or open the file in a private/incognito window. |
| Changes are not remembered between visits | Your browser blocks local storage, which is common in private windows. The demo still works, but starts fresh each time. |

---

## Demo vs. the real application

| | Demo (`horizon-demo.html`) | Real application |
|---|---|---|
| Installation | None | Node.js + `npm install` (see the [main README](../README.md)) |
| Data | Fake, stored in your browser | SQLite database shared by everyone |
| AI apps | Built-in fake HIRO / HIPPO / HORSE | Real apps send tasks through the REST API |
| Users | 3 fixed demo accounts | Real accounts created by an admin |
| Clock | Can fast-forward | Real time |
| Admin page | Not included | Users and API keys |
| One-click demo login and demo controls | Always | Only with `DEMO_MODE=true` in `.env` |
| Where the tasks come from | Fake apps inside the file | The real AI apps (`ai-applications/`) in their demo mode: sample PDFs, dummy reader, same flow as production |

The colors, the 3-day rule, the demo accounts and the fake jobs are the same in both, because they come from the same shared code (`lib/board.ts`, `lib/demoData.ts`). Turn on `DEMO_MODE=true` to make the real application look and behave like this demo.

---

## For developers

`horizon-demo.html` is generated. Don't edit it by hand. Edit `demo/src/demo.ts` or `demo/src/template.html`, then run `npm run build:demo`. The board rules come from `lib/board.ts`, the same code the real application uses. See the [main README](../README.md#shared-code-between-the-app-and-the-demo).

/**
 * Stand-alone demo of the Horizon board.
 *
 * Edit this file (and template.html), then run `npm run build:demo` to
 * regenerate demo/horizon-demo.html. The board rules, labels and texts come
 * from lib/board.ts, the same code the real app uses.
 */
import { AI_APPS, type AiAppName } from "../../lib/constants";
import {
  DEMO_MAX_OPEN,
  DEMO_NEW_TASK_PER_SECOND,
  DEMO_PASSWORD,
  DEMO_RUN_MS,
  demoProgress,
  demoResultFor,
  findDemoUser,
  initialDemoTasks,
  randomDemoJob,
} from "../../lib/demoData";
import {
  COLUMNS,
  DETAIL_TEXT,
  STATUS_LABEL,
  ageText,
  groupIntoColumns,
  taskAction,
  taskColor,
  taskFacts,
  cardSummary,
  visibleResult,
  type TaskColor,
} from "../../lib/board";

// ---------- Demo data ----------

const DAY = 24 * 60 * 60 * 1000;
const STORE_KEY = "horizon-demo-v1";

type AppName = AiAppName;

interface DemoTask {
  id: string;
  app: AppName;
  title: string;
  description: string; // what the AI app is asked to do
  result: string | null; // what it found; only known once it has finished
  status: "RUNNING" | "READY" | "DONE";
  createdAt: number;
  readyAt: number | null;
  runMs: number; // how long the fake AI job takes
  completedAt: number | null;
  completedBy: string | null;
}

interface DemoState {
  offset: number; // "fast-forward" added to the real clock
  user: string | null;
  tasks: DemoTask[];
}

// ---------- State ----------

let state: DemoState = load() ?? freshState();
let paused = false;
let filterApp: AppName | null = null;

/** Simulated clock: real time plus any fast-forward offset. */
const now = () => Date.now() + state.offset;
const colorOf = (t: DemoTask) => taskColor(t, new Date(now()));

/** The shared starting board (lib/demoData.ts), as demo tasks. */
function freshState(): DemoState {
  return {
    offset: 0,
    user: null,
    tasks: initialDemoTasks(Date.now()).map((t) => ({
      id: crypto.randomUUID(),
      app: t.app,
      title: t.title,
      description: t.description,
      result: t.result,
      status: t.status,
      createdAt: t.createdAt,
      readyAt: t.readyAt,
      runMs: 20_000,
      completedAt: t.completedAt,
      completedBy: t.completedBy,
    })),
  };
}

function load(): DemoState | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
    return s && Array.isArray(s.tasks) ? s : null;
  } catch {
    return null;
  }
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: the demo still works */
  }
}

// ---------- Fake AI apps ----------

function createTask(app?: AppName) {
  const busy = new Set(state.tasks.filter((t) => t.status !== "DONE").map((t) => t.title));
  const seen = new Set(state.tasks.map((t) => t.title));
  const { app: name, title, task } = randomDemoJob(app, Math.random, busy, seen);
  state.tasks.push({
    id: crypto.randomUUID(),
    app: name,
    title,
    description: task,
    result: null, // unknown until the fake AI app has finished
    status: "RUNNING",
    createdAt: now(),
    readyAt: null,
    runMs: DEMO_RUN_MS.min + Math.random() * (DEMO_RUN_MS.max - DEMO_RUN_MS.min),
    completedAt: null,
    completedBy: null,
  });
  toast(`${name} started: ${title}`);
}

function tick() {
  let changed = false;
  if (!paused) {
    for (const t of state.tasks) {
      if (t.status === "RUNNING" && now() - t.createdAt >= t.runMs) {
        t.status = "READY";
        t.readyAt = now();
        t.result = demoResultFor(t.app, t.title); // the AI app reports its result
        changed = true;
        toast(`${t.app} finished: ${t.title}`);
      }
    }
    // Roughly one new task every ~12 seconds, keeping the board readable.
    const open = state.tasks.filter((t) => t.status !== "DONE").length;
    if (open < DEMO_MAX_OPEN && Math.random() < DEMO_NEW_TASK_PER_SECOND) {
      createTask();
      changed = true;
    }
  }
  if (changed) save();
  render();
}

// ---------- DOM helpers ----------

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const DOT: Record<TaskColor, string> = {
  red: "var(--red)",
  orange: "var(--orange)",
  green: "var(--green)",
  grey: "var(--grey)",
};

const progressPct = (t: DemoTask) => demoProgress(t.createdAt, t.runMs, now()) + "%";

function actionButton(t: DemoTask) {
  const action = taskAction(t.status);
  if (action === "complete") return `<button class="small dark" data-complete="${t.id}">Mark complete</button>`;
  if (action === "reopen") return `<button class="small ghost" data-reopen="${t.id}">Reopen</button>`;
  return "";
}

const stateChip = (c: TaskColor) =>
  `<span class="state"><span class="dot" style="background:${DOT[c]}"></span>${STATUS_LABEL[c]}</span>`;

// ---------- Board (rendered without flicker) ----------
// The layout is built once. After that, each card is a long-lived element:
// every second only its age text and progress bar change. Its content is
// rebuilt only when the task really changes (e.g. running → ready), and only
// brand-new tasks fade in.

const cardEls = new Map<string, { el: HTMLElement; sig: string | null }>();
let layoutBuilt = false;
let animateNew = false; // false while filling the board the first time

function ensureLayout() {
  if (layoutBuilt) return;
  layoutBuilt = true;
  $("board").innerHTML = `<div class="columns">${COLUMNS.map(
    ({ color: c, title, hint }) => `<section>
      <div class="col-head"><span class="dot" style="background:${DOT[c]}"></span>
        <h2>${title} <span class="count">(<span data-count="${c}">0</span>)</span></h2></div>
      <p class="col-hint">${hint}</p>
      <div class="stack" data-list="${c}"></div>
      <p class="empty" data-empty="${c}">Nothing here</p>
    </section>`,
  ).join("")}</div>`;
}

function cardFor(t: DemoTask): HTMLElement {
  let entry = cardEls.get(t.id);
  if (!entry) {
    const el = document.createElement("article");
    el.dataset.id = t.id;
    if (animateNew) {
      el.classList.add("enter");
      el.addEventListener("animationend", () => el.classList.remove("enter"), { once: true });
    }
    entry = { el, sig: null };
    cardEls.set(t.id, entry);
  }
  const { el } = entry;
  const c = colorOf(t);
  const summary = cardSummary(t);
  const sig = [c, t.status, t.app, t.title, summary?.text].join("|");
  if (entry.sig !== sig) {
    entry.sig = sig;
    el.className = `card ${c}` + (el.classList.contains("enter") ? " enter" : "");
    el.innerHTML =
      t.status === "RUNNING"
        ? // While the AI app is processing: just the app and the file name.
          `<div class="card-top"><span class="badge">${t.app}</span></div>
           <h3 class="file"><a href="#task/${t.id}">${esc(t.title)}</a></h3>`
        : `<div class="card-top"><span class="badge">${t.app}</span>${stateChip(c)}</div>
           <h3 class="file"><a href="#task/${t.id}">${esc(t.title)}</a></h3>
           ${summary?.kind === "result" ? `<p class="result"><strong>Result:</strong> ${esc(summary.text)}</p>`
             : summary ? `<p>${esc(summary.text)}</p>` : ""}
           <div class="card-foot"><span class="age"></span>${actionButton(t)}</div>`;
  }
  // Cheap per-second updates; only touch the DOM when the value differs.
  setText(el.querySelector(".age"), ageText(t, now()));
  setWidth(el.querySelector<HTMLElement>(".progress div"), progressPct(t));
  return el;
}

function setText(el: Element | null, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}
function setWidth(el: HTMLElement | null, width: string) {
  if (el && el.style.width !== width) el.style.width = width;
}

/** Puts the given cards into the container in order, moving as little as possible. */
function syncList(container: Element, tasks: DemoTask[]) {
  let expected = container.firstElementChild;
  for (const t of tasks) {
    const el = cardFor(t);
    if (el !== expected) container.insertBefore(el, expected);
    else expected = expected.nextElementSibling;
  }
  // Anything left after the last expected card does not belong here.
  while (expected) {
    const next = expected.nextElementSibling;
    expected.remove();
    expected = next;
  }
}

function renderChrome() {
  $("appPills").innerHTML = [null, ...AI_APPS]
    .map(
      (a) =>
        `<button class="pill ${filterApp === a ? "active" : ""}" data-app="${a ?? ""}">${a ?? "All apps"}</button>`,
    )
    .join("");
}

function render() {
  if (!state.user) return;
  setText($("clock"), state.offset ? `Demo clock: +${Math.round(state.offset / DAY)} day(s)` : "");
  setText($("pauseBtn"), paused ? "Resume AI apps" : "Pause AI apps");

  ensureLayout();
  const tasks = state.tasks.filter((t) => !filterApp || t.app === filterApp);
  const groups = groupIntoColumns(tasks, now());

  // Forget cards that are no longer shown.
  const shown = new Set(tasks.map((t) => t.id));
  for (const [id, { el }] of cardEls) {
    if (!shown.has(id)) {
      el.remove();
      cardEls.delete(id);
    }
  }

  const board = $("board");
  for (const { color: c } of COLUMNS) {
    const list = groups[c];
    syncList(board.querySelector(`[data-list="${c}"]`)!, list);
    setText(board.querySelector(`[data-count="${c}"]`), String(list.length));
    board.querySelector(`[data-empty="${c}"]`)!.classList.toggle("hidden", list.length > 0);
  }
  animateNew = true;
  renderDetail();
}

// ---------- Task detail page (#task/<id>) ----------
// Like the cards, the page is rebuilt only when the task really changes;
// every second only the times and the progress bar are updated.

let currentTaskId: string | null = null;
let detailSig: string | null = null;

function route() {
  const m = location.hash.match(/^#task\/(.+)$/);
  currentTaskId = m ? decodeURIComponent(m[1]) : null;
  const onDetail = !!currentTaskId;
  $("board").classList.toggle("hidden", onDetail);
  $("filters").classList.toggle("hidden", onDetail);
  $("detail").classList.toggle("hidden", !onDetail);
  detailSig = null;
  window.scrollTo(0, 0);
  render();
}

function renderDetail() {
  if (!currentTaskId) return;
  const box = $("detail");
  const t = state.tasks.find((x) => x.id === currentTaskId);
  if (!t) {
    if (detailSig !== "missing") {
      detailSig = "missing";
      box.innerHTML = `<a class="back" href="#">← Back to board</a>
        <div class="panel"><h2>Task not found</h2>
        <p>This task no longer exists. It may have been removed when the demo was reset.</p></div>`;
    }
    return;
  }

  const c = colorOf(t);
  const running = t.status === "RUNNING";
  const facts = taskFacts(t, now());
  const result = visibleResult(t);
  const sig = [t.id, c, t.status, t.completedBy, result].join("|");
  if (detailSig !== sig) {
    detailSig = sig;
    box.innerHTML = `
      <a class="back" href="#">← Back to board</a>

      <div class="detail-head ${c}">
        <div class="card-top"><span class="badge">${t.app}</span>${stateChip(c)}</div>
        <h1>${esc(t.title)}</h1>
        <div class="row"><span class="age" data-f="age"></span>${actionButton(t)}</div>
      </div>

      <section class="panel">
        <h2>Task</h2>
        <p>${esc(t.description)}</p>
        <dl class="facts">${facts.map((f, i) => `<dt>${f.label}</dt><dd data-f="fact${i}"></dd>`).join("")}</dl>
      </section>

      <section class="panel">
        <h2>Process</h2>
        ${
          running
            ? `<div class="working"><span>${DETAIL_TEXT.working(t.app)}</span>
          <div class="progress"><div style="width:0%"></div></div><span data-f="pct"></span></div>`
            : ""
        }
        <div class="placeholder"><strong>${DETAIL_TEXT.comingSoon}</strong>${DETAIL_TEXT.process(t.app)}</div>
      </section>

      <section class="panel">
        <h2>Result</h2>
        ${
          result
            ? `<p class="result-text">${esc(result)}</p>`
            : `<div class="placeholder">${running ? `<strong>Not ready yet</strong>` : ""}${DETAIL_TEXT.result(t.app, running)}</div>`
        }
      </section>`;
  }

  // Live values
  const field = (f: string) => box.querySelector(`[data-f="${f}"]`);
  setText(field("age"), ageText(t, now()));
  facts.forEach((f, i) => setText(field(`fact${i}`), f.value));
  if (running) {
    const pct = progressPct(t);
    setWidth(box.querySelector<HTMLElement>(".progress div"), pct);
    setText(field("pct"), pct);
  }
}

// ---------- Toast ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(msg: string) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2500);
}

// ---------- Login ----------

function showBoard() {
  const loggedIn = !!state.user;
  $("loginView").classList.toggle("hidden", loggedIn);
  $("boardView").classList.toggle("hidden", !loggedIn);
  if (loggedIn) {
    $("userName").textContent = state.user;
    renderChrome();
    render();
  }
}

// ---------- Events ----------

function loginAs(email: string) {
  const user = findDemoUser(email);
  if (!user) return;
  $("loginError").textContent = "";
  state.user = user.name;
  save();
  showBoard();
}

$("loginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = ($("email") as HTMLInputElement).value.trim().toLowerCase();
  const password = ($("password") as HTMLInputElement).value;
  if (!findDemoUser(email) || password !== DEMO_PASSWORD) {
    $("loginError").textContent = "Wrong email or password.";
    return;
  }
  loginAs(email);
});

$("logoutBtn").onclick = () => {
  state.user = null;
  save();
  showBoard();
};
$("pauseBtn").onclick = () => {
  paused = !paused;
  render();
};
$("newTaskBtn").onclick = () => {
  createTask();
  save();
  render();
};
$("ffBtn").onclick = () => {
  // Running tasks keep their progress; only the "ready" age moves forward.
  for (const t of state.tasks) if (t.status === "RUNNING") t.createdAt += DAY;
  state.offset += DAY;
  save();
  render();
  toast("Moved the clock forward 1 day");
};
$("resetBtn").onclick = () => {
  if (!confirm("Reset the demo to its starting tasks?")) return;
  const user = state.user;
  state = freshState();
  state.user = user;
  save();
  render();
};

document.addEventListener("click", (e) => {
  const target = e.target as Element;
  const b = target.closest("button");
  if (!b) {
    // A click anywhere on a card (except its buttons and links) opens the task page.
    const card = target.closest<HTMLElement>("article.card[data-id]");
    if (card && !target.closest("a")) location.hash = `#task/${card.dataset.id}`;
    return;
  }
  // "Log in as demo user" buttons on the login page: no password needed.
  if (b.dataset.demoLogin) {
    loginAs(b.dataset.demoLogin);
    return;
  }
  if (b.dataset.app !== undefined) {
    filterApp = (b.dataset.app || null) as AppName | null;
    renderChrome();
    render();
  }
  const find = (id: string) => state.tasks.find((t) => t.id === id);
  if (b.dataset.complete) {
    const t = find(b.dataset.complete);
    if (t?.status === "READY") {
      t.status = "DONE";
      t.completedAt = now();
      t.completedBy = state.user;
      save();
      render();
      toast("Task completed");
    }
  }
  if (b.dataset.reopen) {
    const t = find(b.dataset.reopen);
    if (t?.status === "DONE") {
      t.status = "READY";
      t.completedAt = null;
      t.completedBy = null;
      save();
      render();
    }
  }
});

window.addEventListener("hashchange", route);

showBoard();
route();
setInterval(tick, 1000);

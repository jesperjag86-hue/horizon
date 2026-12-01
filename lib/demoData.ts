/**
 * Demo data shared by the stand-alone demo (demo/src/demo.ts) and the real
 * app's demo mode (DEMO_MODE=true). Pure code only: no Node, Prisma, React
 * or DOM, so it runs in both places.
 */
import { AI_APPS, type AiAppName } from "./constants";

const DAY = 24 * 60 * 60 * 1000;

// ---------- Accounts ----------

export const DEMO_PASSWORD = "demo";

export const DEMO_USERS = [
  { email: "anna@horizon.demo", name: "Anna Jensen", role: "EMPLOYEE" },
  { email: "peter@horizon.demo", name: "Peter Holm", role: "EMPLOYEE" },
  { email: "admin@horizon.demo", name: "Admin", role: "ADMIN" },
] as const;

export type DemoUser = (typeof DEMO_USERS)[number];

export function findDemoUser(email: string): DemoUser | null {
  const e = email.trim().toLowerCase();
  return DEMO_USERS.find((u) => u.email === e) ?? null;
}

// ---------- Jobs the fake AI apps produce ----------

export const DEMO_JOBS: Record<AiAppName, readonly (readonly [title: string, description: string])[]> = {
  // HIRO reads incoming invoices.
  HIRO: [
    ["Unclear invoice: Fjordtech ApS #A-2209", "The amount does not match the purchase order. Needs a manual check."],
    ["Invoice read: Nordlys Office Supplies #4471", "Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve."],
    ["Invoice batch: 23 supplier invoices", "23 invoices read and registered. 2 are missing a PO number."],
    ["Credit note read: Bakken Transport #CN-118", "Credit note of DKK 3,200 read and linked to invoice #88123."],
  ],
  // HIPPO is an underwriting (UW) line reader: it reads insurance policies,
  // extracts the most important features and stores them in the administrative tool.
  HIPPO: [
    ["Policy read: Hansen Byg A/S – commercial property", "Sum insured, deductible and 12 coverage lines extracted and stored in the administrative tool."],
    ["Policy read: Skov & Co – liability", "Limit DKK 10m, 3 coverage lines and 2 exclusions extracted. Stored in the administrative tool."],
    ["Unclear policy: Nordic Freight – cargo", "2 exclusions could not be matched to a known clause. Needs an underwriter's check."],
    ["Policy batch: 14 motor fleet policies", "14 policies read and stored. 1 is missing the vehicle list."],
  ],
  // HORSE compares an old and a new version of an insurance policy.
  HORSE: [
    ["Policy comparison: Østergaard Holding – motor fleet", "Old vs new: 2 vehicles removed, 1 added. Premium unchanged."],
    ["Policy comparison: Hansen Byg A/S – 2025 vs 2026", "3 changes found: higher deductible, new flood exclusion, premium +8%."],
    ["Unclear comparison: Nordic Freight – cargo", "The new policy has a clause with no match in the old one. Needs an underwriter's check."],
    ["Policy comparison: Skov & Co – liability renewal", "Limit raised from DKK 5m to 10m. No other changes."],
  ],
};

export function randomDemoJob(app?: AiAppName, rand: () => number = Math.random) {
  const name = app ?? AI_APPS[Math.floor(rand() * AI_APPS.length)];
  const jobs = DEMO_JOBS[name];
  const [title, description] = jobs[Math.floor(rand() * jobs.length)];
  return { app: name, title, description };
}

// ---------- Simulation settings ----------

/** A fake AI job takes between 8 and 22 seconds. */
export const DEMO_RUN_MS = { min: 8_000, max: 22_000 } as const;
/** No new fake tasks while this many tasks are open, to keep the board readable. */
export const DEMO_MAX_OPEN = 14;
/** Chance per second that a fake AI app starts a new task (about one every 12 s). */
export const DEMO_NEW_TASK_PER_SECOND = 1 / 12;

/**
 * A stable run time for a task, derived from its id. Used by the real app,
 * which has no column to store a per-task run time.
 */
export function demoRunMs(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const span = DEMO_RUN_MS.max - DEMO_RUN_MS.min;
  return DEMO_RUN_MS.min + ((h >>> 0) % span);
}

/** Progress of a running fake job, 0–100. */
export function demoProgress(startedAt: number, runMs: number, now: number): number {
  return Math.round(Math.min(100, Math.max(0, ((now - startedAt) / runMs) * 100)));
}

// ---------- Starting tasks ----------

export interface DemoStartTask {
  key: string; // stable id for this starting task
  app: AiAppName;
  title: string;
  description: string;
  status: "RUNNING" | "READY" | "DONE";
  createdAt: number;
  readyAt: number | null;
  completedAt: number | null;
  completedBy: string | null; // demo user's name
}

/**
 * The board a fresh demo starts with: one overdue, two ready, two running
 * and one completed task.
 */
export function initialDemoTasks(now: number = Date.now()): DemoStartTask[] {
  const job = (app: AiAppName, i: number) => ({ app, title: DEMO_JOBS[app][i][0], description: DEMO_JOBS[app][i][1] });
  const ready = (key: string, app: AiAppName, i: number, readyAgo: number): DemoStartTask => ({
    key, ...job(app, i), status: "READY",
    createdAt: now - readyAgo - 3600_000, readyAt: now - readyAgo, completedAt: null, completedBy: null,
  });
  const running = (key: string, app: AiAppName, i: number, startedAgo: number): DemoStartTask => ({
    key, ...job(app, i), status: "RUNNING",
    createdAt: now - startedAgo, readyAt: null, completedAt: null, completedBy: null,
  });
  return [
    ready("start-1", "HIRO", 0, 4 * DAY), // overdue (red)
    ready("start-2", "HIPPO", 0, 2 * 3600_000), // ready (green)
    ready("start-3", "HORSE", 1, 1 * DAY), // ready (green)
    running("start-4", "HORSE", 0, 5_000),
    running("start-5", "HIRO", 1, 12_000),
    {
      key: "start-6", ...job("HIPPO", 1), status: "DONE",
      createdAt: now - 3 * DAY - 3600_000, readyAt: now - 3 * DAY,
      completedAt: now - 2 * DAY, completedBy: "Peter Holm",
    },
  ];
}

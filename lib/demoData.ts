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

/**
 * A fake AI job. The title and task are known when the job starts; the
 * result only exists once the AI app has finished.
 */
export interface DemoJob {
  /** The PDF file the AI app reads (HORSE: the old and the new PDF). */
  title: string;
  /** What the AI app is asked to do (shown on the task page). */
  task: string;
  /** What the AI app found (shown only when it is done). */
  result: string;
}

const job = (title: string, task: string, result: string): DemoJob => ({ title, task, result });

export const DEMO_JOBS: Record<AiAppName, readonly DemoJob[]> = {
  // HIRO reads incoming invoices.
  HIRO: [
    job("fjordtech_invoice_A-2209.pdf",
      "Read the invoice and match it to the purchase order.",
      "The amount does not match the purchase order. Needs a manual check."),
    job("nordlys_office_invoice_4471.pdf",
      "Read supplier, amount and due date.",
      "Supplier, amount DKK 12,480 and due date 15 Dec read. Ready to approve."),
    job("mortensen_el_invoice_10234.pdf",
      "Read the invoice and register it.",
      "Invoice of DKK 8,750 read. The PO number is missing."),
    job("bakken_transport_creditnote_CN-118.pdf",
      "Read the credit note and link it to the original invoice.",
      "Credit note of DKK 3,200 read and linked to invoice #88123."),
  ],
  // HIPPO is an underwriting (UW) line reader: it reads insurance policies,
  // extracts the most important features and stores them in the administrative tool.
  HIPPO: [
    job("hansen_byg_property_policy_2026.pdf",
      "Extract the key features and store them in the administrative tool.",
      "Sum insured, deductible and 12 coverage lines extracted. Ready to store in the administrative tool."),
    job("skov_co_liability_policy.pdf",
      "Extract the key features and store them in the administrative tool.",
      "Limit DKK 10m, 3 coverage lines and 2 exclusions extracted. Ready to store in the administrative tool."),
    job("nordic_freight_cargo_policy.pdf",
      "Extract the key features and store them in the administrative tool.",
      "2 exclusions could not be matched to a known clause. Needs an underwriter's check."),
    job("ostergaard_fleet_policy_2026.pdf",
      "Extract the key features and store them in the administrative tool.",
      "14 vehicles and a deductible of DKK 5,000 per claim extracted. 1 vehicle has no registration number."),
  ],
  // HORSE compares an old and a new version of an insurance policy.
  HORSE: [
    job("ostergaard_fleet_2025.pdf vs ostergaard_fleet_2026.pdf",
      "Compare the old and the new policy.",
      "2 vehicles removed, 1 added. Premium unchanged."),
    job("hansen_byg_property_2025.pdf vs hansen_byg_property_2026.pdf",
      "Compare the 2025 and the 2026 policy.",
      "3 changes found: higher deductible, new flood exclusion, premium +8%."),
    job("nordic_freight_cargo_2025.pdf vs nordic_freight_cargo_2026.pdf",
      "Compare the old and the new policy.",
      "The new policy has a clause with no match in the old one. Needs an underwriter's check."),
    job("skov_co_liability_2025.pdf vs skov_co_liability_2026.pdf",
      "Compare the old and the new policy.",
      "Limit raised from DKK 5m to 10m. No other changes."),
  ],
};

/**
 * How each AI app presents itself on its result page, and what "store"
 * means there. Results are stored in the AI app, not in Horizon; storing
 * moves the task to Completed in Horizon.
 */
export const DEMO_APP_INFO: Record<AiAppName, { tagline: string; storeLabel: string; storedText: string; color: string }> = {
  HIRO: {
    tagline: "Invoice reader",
    storeLabel: "Store in the finance system",
    storedText: "The invoice data is stored in the finance system.",
    color: "#1d4ed8",
  },
  HIPPO: {
    tagline: "UW line reader for insurance policies",
    storeLabel: "Store in the administrative tool",
    storedText: "The key features are stored in the administrative tool.",
    color: "#7c3aed",
  },
  HORSE: {
    tagline: "Compares old and new policies",
    storeLabel: "Store the comparison on the policy",
    storedText: "The comparison is stored on the policy.",
    color: "#0f766e",
  },
};

/**
 * A random job a fake AI app starts. The result is only used when it finishes.
 * It prefers a PDF that is not on the board at all; then one that is only
 * completed; a file that is still open (`busyFiles`) is picked only when
 * every file is open, so the same PDF is not processed twice at once.
 */
export function randomDemoJob(
  app?: AiAppName,
  rand: () => number = Math.random,
  busyFiles: ReadonlySet<string> = new Set(),
  seenFiles: ReadonlySet<string> = busyFiles,
) {
  const candidates = (app ? [app] : [...AI_APPS]).flatMap((a) => DEMO_JOBS[a].map((j) => ({ app: a, ...j })));
  const unseen = candidates.filter((j) => !seenFiles.has(j.title));
  const notBusy = candidates.filter((j) => !busyFiles.has(j.title));
  const pool = unseen.length ? unseen : notBusy.length ? notBusy : candidates;
  return pool[Math.floor(rand() * pool.length)];
}

/** The result a fake AI app reports when it finishes the job with this title. */
export function demoResultFor(app: string, title: string): string | null {
  return DEMO_JOBS[app as AiAppName]?.find((j) => j.title === title)?.result ?? null;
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
  description: string; // what the AI app is asked to do
  result: string | null; // null while the task is running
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
  const job = (app: AiAppName, i: number) => {
    const j = DEMO_JOBS[app][i];
    return { app, title: j.title, description: j.task, result: j.result };
  };
  const ready = (key: string, app: AiAppName, i: number, readyAgo: number): DemoStartTask => ({
    key, ...job(app, i), status: "READY",
    createdAt: now - readyAgo - 3600_000, readyAt: now - readyAgo, completedAt: null, completedBy: null,
  });
  const running = (key: string, app: AiAppName, i: number, startedAgo: number): DemoStartTask => ({
    key, ...job(app, i), result: null, status: "RUNNING",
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

/**
 * Board logic shared by the real app (Next.js) and the stand-alone demo
 * (demo/src/demo.ts, bundled into demo/horizon-demo.html).
 *
 * Keep this file free of Node, Prisma, React and DOM code so it runs in
 * both places. Dates may be Date objects (real app), epoch milliseconds
 * (demo) or ISO strings (JSON).
 */
import { taskColor, type TaskColor } from "./taskColor";

export { taskColor, OVERDUE_MS, type TaskColor } from "./taskColor";

export type DateLike = Date | number | string;

export function toMs(date: DateLike): number {
  if (date instanceof Date) return date.getTime();
  return typeof date === "number" ? date : new Date(date).getTime();
}

/** The fields the board needs from a task, in either app. */
export interface TaskTimes {
  status: string;
  createdAt: DateLike;
  readyAt: DateLike | null;
  completedAt: DateLike | null;
  completedBy?: string | null;
}

// ---------- Labels and columns ----------

export const STATUS_LABEL: Record<TaskColor, string> = {
  red: "Overdue",
  orange: "Running",
  green: "Ready",
  grey: "Completed",
};

/** Board columns, left to right (most urgent first). */
export const COLUMNS: readonly { color: TaskColor; title: string; hint: string }[] = [
  { color: "red", title: "Overdue", hint: "Ready for more than 3 days" },
  { color: "green", title: "Ready", hint: "Waiting for an employee" },
  { color: "orange", title: "Running", hint: "AI is still working" },
  { color: "grey", title: "Completed", hint: "Handled by an employee" },
];

/**
 * The AI app's result, or null while it is still running: a result is only
 * known (and only shown) once the AI app has finished.
 */
export function visibleResult(task: { status: string; result?: string | null }): string | null {
  if (task.status === "RUNNING") return null;
  return task.result?.trim() ? task.result : null;
}

/**
 * The text under the title on a board card. While the AI app is processing,
 * the card shows only the app and the file name, so there is no text.
 * Once it is done: the result, or the description if the app sent no result.
 */
export function cardSummary(task: {
  status: string;
  result?: string | null;
  description?: string | null;
}): { kind: "result" | "description"; text: string } | null {
  if (task.status === "RUNNING") return null;
  const result = visibleResult(task);
  if (result) return { kind: "result", text: result };
  return task.description ? { kind: "description", text: task.description } : null;
}

/**
 * Where clicking a task takes the employee. Results are stored in the AI app
 * itself, so a task with a result opens the AI app's result page
 * (`resultUrl`). A running task, or one without a link, opens Horizon's own
 * task page.
 */
export function openTarget(
  task: { status: string; resultUrl?: string | null },
  horizonHref: string,
  demoUser?: string | null,
): { href: string; inApp: boolean } {
  if (task.status !== "RUNNING" && task.resultUrl) {
    return { href: demoUser ? withDemoUser(task.resultUrl, demoUser) : task.resultUrl, inApp: true };
  }
  return { href: horizonHref, inApp: false };
}

/**
 * Demo mode only: tells the AI app who is clicking, so it opens the task at
 * once instead of asking for a login (the AI apps accept this only in their
 * own demo mode). In production the AI app asks for a login (later: single sign-on).
 */
export function withDemoUser(url: string, email: string): string {
  const [base, hash = ""] = url.split("#");
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}demo_user=${encodeURIComponent(email)}${hash ? `#${hash}` : ""}`;
}

/** Button text for going to the AI app: store a ready result, or view a stored one. */
export function openInAppLabel(app: string, status: string): string {
  if (app === "MAIL") return status === "DONE" ? "View mail" : "Route mail"; // the mail handler's "Needs routing"
  return status === "DONE" ? `View in ${app}` : `Open in ${app}`;
}

// ---------- Time texts ----------

/** "just now", "42 s ago", "5 min ago", "3 h ago", "4 days ago". */
export function timeAgo(date: DateLike, now: DateLike = Date.now()): string {
  const diff = toMs(now) - toMs(date);
  const mins = Math.floor(diff / 60_000);
  if (diff < 10_000) return "just now";
  if (mins < 1) return `${Math.floor(diff / 1000)} s ago`;
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** The age line on a card: "Started …", "Ready …" or "Completed … by Anna". */
export function ageText(task: TaskTimes, now: DateLike = Date.now()): string {
  if (task.status === "DONE" && task.completedAt) {
    return `Completed ${timeAgo(task.completedAt, now)}${task.completedBy ? ` by ${task.completedBy}` : ""}`;
  }
  if (task.status === "READY" && task.readyAt) return `Ready ${timeAgo(task.readyAt, now)}`;
  return `Started ${timeAgo(task.createdAt, now)}`;
}

/** "1 Dec 2026, 14:07" in the viewer's locale. */
export function formatDateTime(date: DateLike, locale?: string): string {
  return new Date(toMs(date)).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

// ---------- Grouping ----------

/**
 * Splits tasks into the board columns.
 * Open columns: the task that has waited longest is on top.
 * Completed: the most recently completed task is on top.
 */
export function groupIntoColumns<T extends TaskTimes>(
  tasks: readonly T[],
  now: DateLike = Date.now(),
): Record<TaskColor, T[]> {
  const nowDate = new Date(toMs(now));
  const groups: Record<TaskColor, T[]> = { red: [], green: [], orange: [], grey: [] };
  for (const t of tasks) groups[taskColor(t, nowDate)].push(t);

  const waitingSince = (t: T) => toMs(t.readyAt ?? t.createdAt);
  for (const color of ["red", "green", "orange"] as const) {
    groups[color].sort((a, b) => waitingSince(a) - waitingSince(b));
  }
  groups.grey.sort((a, b) => toMs(b.completedAt ?? 0) - toMs(a.completedAt ?? 0));
  return groups;
}

// ---------- Task detail page ----------

/** Placeholder texts for the parts of the task page that are not built yet. */
export const DETAIL_TEXT = {
  comingSoon: "Coming soon",
  working: (app: string) => `${app} is working on this task…`,
  process: (app: string) =>
    `The steps ${app} takes to solve this task will be shown here when the AI applications are connected.`,
  /** Shown in the Result section while there is no result to show. */
  result: (app: string, running: boolean) =>
    running ? `The result will appear here when ${app} has finished.` : `${app} did not send a result for this task.`,
  resultLabel: "Result",
} as const;

/** Rows of the "Task" facts list on the detail page. */
export function taskFacts(
  task: TaskTimes & { app: string },
  now: DateLike = Date.now(),
): { label: string; value: string }[] {
  const when = (d: DateLike | null) => (d ? `${formatDateTime(d)} (${timeAgo(d, now)})` : "Not yet");
  return [
    { label: "AI application", value: task.app },
    { label: "Status", value: STATUS_LABEL[taskColor(task, new Date(toMs(now)))] },
    { label: "Started", value: when(task.createdAt) },
    { label: "Ready", value: when(task.readyAt) },
    {
      label: "Completed",
      value: task.completedAt
        ? `${formatDateTime(task.completedAt)} by ${task.completedBy ?? "unknown"}`
        : "Not yet",
    },
  ];
}

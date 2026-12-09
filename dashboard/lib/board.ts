/**
 * The board's rules: stages and columns, labels, sorting, time texts, the
 * texts on the task page. Used by the pages (server) and the cards (browser),
 * so it holds no Node, Prisma or React code. Dates may be Date objects, epoch
 * milliseconds or ISO strings (JSON).
 */
import { IN_FLIGHT, type TaskStatus } from "./constants";
import { taskStage, type Stage } from "./stage";

export { taskStage, OVERDUE_MS, type Stage } from "./stage";

export type DateLike = Date | number | string;

export function toMs(date: DateLike): number {
  if (date instanceof Date) return date.getTime();
  return typeof date === "number" ? date : new Date(date).getTime();
}

/** The fields the board needs from a task. */
export interface TaskTimes {
  status: string;
  createdAt: DateLike;
  /** When the task entered its current status (falls back to createdAt). */
  statusAt?: DateLike | null;
  readyAt: DateLike | null;
  completedAt: DateLike | null;
  completedBy?: string | null;
}

/** Still being worked on by the mail handler or an AI app: nothing for a person to do yet. */
export function isInFlight(status: string): boolean {
  return IN_FLIGHT.includes(status as TaskStatus);
}

// ---------- Stages and columns ----------

export const STAGES: Record<Stage, { title: string; hint: string }> = {
  mailbox: { title: "Mailbox", hint: "Mail received" },
  processing: { title: "Processing", hint: "Mail handler is choosing the AI app" },
  staging: { title: "Staging", hint: "Waiting for the AI app" },
  running: { title: "Running", hint: "AI app is reading" },
  ready: { title: "Ready", hint: "Waiting for an employee" },
  failure: { title: "Failure", hint: "The mail handler needs a person" },
  overdue: { title: "Overdue", hint: "Ready for more than 3 days" },
  done: { title: "Completed", hint: "Stored by an employee" },
};

/** The pipeline, left to right: where the work flows by itself. */
export const PIPELINE: readonly Stage[] = ["mailbox", "processing", "staging", "running", "ready"];
/** After the pipeline: what needs a person now. */
export const NEEDS_PERSON: readonly Stage[] = ["failure", "overdue"];
/** Every column on the board, in order. Completed tasks have their own tab. */
export const BOARD_COLUMNS: readonly Stage[] = [...PIPELINE, ...NEEDS_PERSON];

/**
 * The result, or null while the work is still under way: a result is only
 * known (and only shown) once the AI app has finished.
 */
export function visibleResult(task: { status: string; result?: string | null }): string | null {
  if (isInFlight(task.status)) return null;
  return task.result?.trim() ? task.result : null;
}

/**
 * The text under the title on a board card. While the work is under way the
 * card shows only the app and the file (or the mail's subject), so there is no
 * text. Afterwards: the result, or the description if there is no result.
 */
export function cardSummary(task: {
  status: string;
  result?: string | null;
  description?: string | null;
}): { kind: "result" | "description"; text: string } | null {
  if (isInFlight(task.status)) return null;
  const result = visibleResult(task);
  if (result) return { kind: "result", text: result };
  return task.description ? { kind: "description", text: task.description } : null;
}

/**
 * Where clicking a task takes the employee. Results are stored in the AI app
 * itself, so a task with a link opens the AI app's result page (`resultUrl`);
 * a mail opens the mail handler's page for that mail. A task the AI app is
 * still working on, or one without a link, opens Horizon's own task page.
 */
export function openTarget(
  task: { status: string; resultUrl?: string | null },
  horizonHref: string,
  demoUser?: string | null,
): { href: string; inApp: boolean } {
  const aiAppBusy = task.status === "STAGED" || task.status === "RUNNING";
  if (!aiAppBusy && task.resultUrl) {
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

/** Button text for going to the AI app or the mail handler. */
export function openInAppLabel(app: string, status: string): string {
  if (app === "MAIL") return status === "FAILED" ? "Open mail" : "View mail";
  return status === "DONE" ? `View in ${app}` : `Open in ${app}`;
}

/** The sender's name from a mail task's description ("Mail from Anna <a@b.c>. Attachments: …"). */
export function mailSender(description: string | null | undefined): string | null {
  const m = description?.match(/^Mail from (.+?)\. Attachments:/);
  if (!m) return null;
  return m[1].replace(/\s*<[^>]*>\s*$/, "").trim() || m[1];
}

// ---------- Time texts ----------

/** "12 s", "5 min", "3 h", "4 days". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const mins = Math.floor(s / 60);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** "just now", "42 s ago", "5 min ago", "3 h ago", "4 days ago". */
export function timeAgo(date: DateLike, now: DateLike = Date.now()): string {
  const diff = toMs(now) - toMs(date);
  if (diff < 10_000) return "just now";
  return `${duration(diff)} ago`;
}

/** How long the task has been in its current stage. */
function inStage(task: TaskTimes, now: DateLike): string {
  return duration(toMs(now) - toMs(task.statusAt ?? task.createdAt));
}

/** The time line on a card, depending on the stage. */
export function ageText(task: TaskTimes, now: DateLike = Date.now()): string {
  switch (taskStage(task, new Date(toMs(now)))) {
    case "mailbox":
      return `In the mailbox for ${inStage(task, now)}`;
    case "processing":
      return `Processing for ${inStage(task, now)}`;
    case "staging":
      return `Queued for ${inStage(task, now)}`;
    case "running":
      return `Reading for ${inStage(task, now)}`;
    case "ready":
      return `Ready ${timeAgo(task.readyAt ?? task.createdAt, now)}`;
    case "overdue":
      return `Waiting for ${duration(toMs(now) - toMs(task.readyAt ?? task.createdAt))}`;
    case "failure":
      return `Failed ${timeAgo(task.statusAt ?? task.createdAt, now)}`;
    case "done":
      return task.completedAt
        ? `Completed ${timeAgo(task.completedAt, now)}${task.completedBy ? ` by ${task.completedBy}` : ""}`
        : "Completed";
  }
}

/** "1 Dec 2026, 14:07" in the viewer's locale. */
export function formatDateTime(date: DateLike, locale?: string): string {
  return new Date(toMs(date)).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

// ---------- Grouping ----------

/**
 * Splits tasks into the stages. In every open column the task that has
 * waited longest is on top; completed tasks: the most recent first.
 */
export function groupByStage<T extends TaskTimes>(tasks: readonly T[], now: DateLike = Date.now()): Record<Stage, T[]> {
  const nowDate = new Date(toMs(now));
  const groups: Record<Stage, T[]> = {
    mailbox: [], processing: [], staging: [], running: [], ready: [], failure: [], overdue: [], done: [],
  };
  for (const t of tasks) groups[taskStage(t, nowDate)].push(t);

  const since = (t: T) => toMs(t.readyAt ?? t.statusAt ?? t.createdAt);
  for (const stage of BOARD_COLUMNS) groups[stage].sort((a, b) => since(a) - since(b));
  groups.done.sort((a, b) => toMs(b.completedAt ?? 0) - toMs(a.completedAt ?? 0));
  return groups;
}

// ---------- Task detail page ----------

/** Texts on the task page. */
export const DETAIL_TEXT = {
  working: (app: string) => `${app} is working on this task…`,
  process: (app: string) =>
    app === "MAIL"
      ? "Every status change of this mail on the board, from the Mailbox on, with the time it took."
      : `Every step this task took: through the mailbox, into ${app}, each step ${app} ran (which language model it called, how long it took, how many tokens), corrections and storing.`,
  /** Shown in the Result section while there is no result to show. */
  result: (app: string, inFlight: boolean) =>
    inFlight ? `The result will appear here when ${app} has finished.` : `${app} did not send a result for this task.`,
  resultLabel: "Result",
} as const;

/** Rows of the "Task" facts list on the detail page. */
export function taskFacts(
  task: TaskTimes & { app: string },
  now: DateLike = Date.now(),
): { label: string; value: string }[] {
  const when = (d: DateLike | null) => (d ? `${formatDateTime(d)} (${timeAgo(d, now)})` : "Not yet");
  return [
    { label: task.app === "MAIL" ? "Sent by" : "AI application", value: task.app === "MAIL" ? "Mail handler" : task.app },
    { label: "Status", value: STAGES[taskStage(task, new Date(toMs(now)))].title },
    { label: "Received", value: when(task.createdAt) },
    { label: "Ready", value: when(task.readyAt) },
    {
      label: "Completed",
      value: task.completedAt
        ? `${formatDateTime(task.completedAt)}${task.completedBy ? ` by ${task.completedBy}` : ""}`
        : "Not yet",
    },
  ];
}

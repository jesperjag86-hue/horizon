import type { TaskStatus } from "./constants";

/**
 * Where a task stands on the board. The pipeline runs left to right:
 *   mailbox → processing → staging → running → ready
 * and two columns need a person: failure (the mail handler gave up) and
 * overdue (ready for more than 3 days). Completed tasks are on their own tab.
 */
export type Stage = "mailbox" | "processing" | "staging" | "running" | "ready" | "failure" | "overdue" | "done";

/** A ready task becomes overdue when it has waited longer than this. */
export const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

const BY_STATUS: Record<TaskStatus, Stage> = {
  RECEIVED: "mailbox",
  PROCESSING: "processing",
  STAGED: "staging",
  RUNNING: "running",
  READY: "ready",
  FAILED: "failure",
  DONE: "done",
};

export function taskStage(
  task: { status: string; readyAt: Date | string | number | null },
  now: Date = new Date(),
): Stage {
  const stage = BY_STATUS[task.status as TaskStatus] ?? "running";
  if (stage !== "ready") return stage;
  const readyAt = task.readyAt ? new Date(task.readyAt) : null;
  return readyAt && now.getTime() - readyAt.getTime() > OVERDUE_MS ? "overdue" : "ready";
}

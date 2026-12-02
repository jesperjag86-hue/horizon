import type { TaskStatus } from "./constants";

export type TaskColor = "red" | "orange" | "green" | "grey";

/** A ready task turns red when it has waited longer than this. */
export const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

export function taskColor(
  task: { status: string; readyAt: Date | string | number | null },
  now: Date = new Date(),
): TaskColor {
  const status = task.status as TaskStatus;
  if (status === "DONE") return "grey";
  if (status === "RUNNING") return "orange";
  const readyAt = task.readyAt ? new Date(task.readyAt) : null;
  if (readyAt && now.getTime() - readyAt.getTime() > OVERDUE_MS) return "red";
  return "green";
}

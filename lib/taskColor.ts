import type { TaskStatus } from "./constants";

export type TaskColor = "red" | "orange" | "green" | "grey";

/** A ready task turns red when it has waited longer than this. */
export const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

/** Sort order on the board: most urgent first. */
export const COLOR_ORDER: Record<TaskColor, number> = { red: 0, orange: 1, green: 2, grey: 3 };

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

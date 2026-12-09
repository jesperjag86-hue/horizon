/**
 * The task's way through the system as Horizon sees it: one TaskEvent per status change
 * (prisma/schema.prisma). The task API records them; "Show the flow" on the task page
 * shows them together with what the AI app reports about its own steps (lib/appFlow.ts).
 */
import { db } from "./db";

/** The task moved to `status`, reported by `app` (MAIL, HIRO, ...). */
export function recordTaskEvent(taskId: string, app: string, status: string, note?: string | null) {
  return db.taskEvent.create({ data: { taskId, app, status, note: note?.slice(0, 500) || null } });
}

/** What to keep with an event: the result line when ready, who completed it when done. */
export function eventNote(status: string, result?: string | null, completedBy?: string | null): string | null {
  if (status === "READY") return result ?? null;
  if (status === "DONE") return completedBy ? `by ${completedBy}` : null;
  return null;
}

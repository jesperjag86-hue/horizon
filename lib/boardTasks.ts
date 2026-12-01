/**
 * Loads tasks from the database and turns them into what the board and the
 * task page show. Server only.
 */
import { db } from "./db";
import { taskColor, visibleResult, type TaskColor } from "./board";
import { demoProgress, demoRunMs } from "./demoData";
import { DEMO_PREFIX } from "./demoServer";

export type BoardTask = {
  id: string;
  title: string;
  description: string | null;
  /** The AI app's result; null while the task is running. */
  result: string | null;
  resultUrl: string | null;
  status: string;
  appName: string;
  color: TaskColor;
  createdAt: Date;
  readyAt: Date | null;
  completedAt: Date | null;
  completedBy: string | null;
  /** 0–100 for a running fake demo job; null when unknown (real AI apps). */
  progress: number | null;
};

const include = { app: true, completedBy: { select: { name: true } } } as const;

export function loadTasks(where: object, orderBy: object, take?: number) {
  return db.task.findMany({ where, include, orderBy, take });
}

export function loadTask(id: string) {
  return db.task.findUnique({ where: { id }, include });
}

type TaskRow = NonNullable<Awaited<ReturnType<typeof loadTask>>>;

export function toBoardTask(t: TaskRow, now: Date, demoMode: boolean): BoardTask {
  const isFakeJob = demoMode && t.status === "RUNNING" && t.externalId.startsWith(DEMO_PREFIX);
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    result: visibleResult(t),
    resultUrl: t.resultUrl,
    status: t.status,
    appName: t.app.name,
    color: taskColor(t, now),
    createdAt: t.createdAt,
    readyAt: t.readyAt,
    completedAt: t.completedAt,
    completedBy: t.completedBy?.name ?? t.completedByName ?? null,
    progress: isFakeJob ? demoProgress(t.createdAt.getTime(), demoRunMs(t.id), now.getTime()) : null,
  };
}

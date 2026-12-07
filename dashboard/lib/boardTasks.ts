/**
 * Loads tasks from the database and turns them into what the board and the
 * task page show. Server only.
 */
import { db } from "./db";
import { taskStage, visibleResult, type Stage } from "./board";

export type BoardTask = {
  id: string;
  /** "by6f": the short id people use to find the task again. */
  shortId: string;
  title: string;
  description: string | null;
  /** The AI app's result; null while the work is under way. */
  result: string | null;
  resultUrl: string | null;
  status: string;
  appName: string;
  stage: Stage;
  createdAt: Date;
  statusAt: Date;
  readyAt: Date | null;
  completedAt: Date | null;
  completedBy: string | null;
};

const include = { app: true, completedBy: { select: { name: true } } } as const;

export function loadTasks(where: object, orderBy: object, take?: number) {
  return db.task.findMany({ where, include, orderBy, take });
}

export function loadTask(id: string) {
  return db.task.findUnique({ where: { id }, include });
}

type TaskRow = NonNullable<Awaited<ReturnType<typeof loadTask>>>;

export function toBoardTask(t: TaskRow, now: Date): BoardTask {
  return {
    id: t.id,
    shortId: t.shortId ?? t.id.slice(-4),
    title: t.title,
    description: t.description,
    result: visibleResult(t),
    resultUrl: t.resultUrl,
    status: t.status,
    appName: t.app.name,
    stage: taskStage(t, now),
    createdAt: t.createdAt,
    statusAt: t.statusAt,
    readyAt: t.readyAt,
    completedAt: t.completedAt,
    completedBy: t.completedBy?.name ?? t.completedByName ?? null,
  };
}

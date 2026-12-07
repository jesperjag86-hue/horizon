import { z } from "zod";

export const createTaskSchema = z.object({
  externalId: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  description: z.string().max(10_000).optional(),
  result: z.string().max(10_000).optional(),
  resultUrl: z.string().url().optional(),
  // The mail handler starts a task as RECEIVED; an AI app as STAGED (or RUNNING).
  status: z.enum(["RECEIVED", "PROCESSING", "STAGED", "RUNNING", "READY", "FAILED"]).default("RUNNING"),
  // The mail handler's task for the mail this PDF came from ("mail-<id>"). The AI app
  // takes that card over, so every task starts in the Mailbox and moves on from there.
  mailTask: z.string().min(1).max(200).optional(),
});

export const updateTaskSchema = z
  .object({
    title: z.string().min(1).max(300).optional(),
    description: z.string().max(10_000).optional(),
    result: z.string().max(10_000).optional(),
    resultUrl: z.string().url().optional(),
    // DONE = the employee stored the result in the AI app (or the mail was routed); the task moves to Completed.
    status: z.enum(["RECEIVED", "PROCESSING", "STAGED", "RUNNING", "READY", "FAILED", "DONE"]).optional(),
    // Who stored the result: a Horizon user's email (linked to that user) or a name.
    completedBy: z.string().min(1).max(200).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

/** Shape returned to AI apps. */
export function serializeTask(task: {
  id: string;
  shortId?: string | null;
  externalId: string;
  title: string;
  description: string | null;
  result: string | null;
  resultUrl: string | null;
  status: string;
  statusAt?: Date;
  createdAt: Date;
  readyAt: Date | null;
  completedAt: Date | null;
  completedByName?: string | null;
  completedBy?: { name: string } | null;
}) {
  return {
    id: task.id,
    shortId: task.shortId ?? null,
    externalId: task.externalId,
    title: task.title,
    description: task.description,
    result: task.result,
    resultUrl: task.resultUrl,
    status: task.status,
    statusAt: task.statusAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
    readyAt: task.readyAt?.toISOString() ?? null,
    completedAt: task.completedAt?.toISOString() ?? null,
    completedBy: task.completedBy?.name ?? task.completedByName ?? null,
  };
}

export function jsonError(status: number, error: string, details?: unknown) {
  return Response.json(details ? { error, details } : { error }, { status });
}

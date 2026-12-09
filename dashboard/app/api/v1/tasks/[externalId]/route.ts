import { db } from "@/lib/db";
import { appFromRequest } from "@/lib/apiKey";
import { jsonError, serializeTask, updateTaskSchema } from "@/lib/taskApi";
import { eventNote, recordTaskEvent } from "@/lib/taskEvents";

type Ctx = { params: Promise<{ externalId: string }> };

/** Returns the caller's task, or an error Response (401/404). */
async function findTask(req: Request, ctx: Ctx) {
  const app = await appFromRequest(req);
  if (!app) return jsonError(401, "Invalid or missing API key");
  const { externalId } = await ctx.params;
  const task = await db.task.findUnique({
    where: { appId_externalId: { appId: app.id, externalId: decodeURIComponent(externalId) } },
  });
  return task ?? jsonError(404, "Task not found");
}

/** GET /api/v1/tasks/{externalId} — read one task (e.g. to see if it was completed). */
export async function GET(req: Request, ctx: Ctx) {
  const task = await findTask(req, ctx);
  if (task instanceof Response) return task;
  return Response.json(serializeTask(task));
}

/**
 * PATCH /api/v1/tasks/{externalId}
 * Update fields, or move the task along the pipeline:
 *   mail handler: RECEIVED → PROCESSING → DONE (routed) or FAILED → DONE (handled by a person)
 *   AI app:       STAGED → RUNNING → READY → DONE (the employee stored the result)
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const task = await findTask(req, ctx);
  if (task instanceof Response) return task;
  if (task.status === "DONE") return jsonError(409, "Task is already completed");

  const body = await req.json().catch(() => null);
  const parsed = updateTaskSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "Invalid body", parsed.error.flatten());

  const { status, completedBy, ...fields } = parsed.data;
  if (status === "DONE" && (task.status === "RUNNING" || task.status === "STAGED")) {
    return jsonError(409, "The AI app is still working on this task: send READY with the result first");
  }
  if (completedBy && status !== "DONE") return jsonError(400, "completedBy is only allowed with status DONE");

  let readyAt = task.readyAt;
  if (status === "READY" && !readyAt) readyAt = new Date();
  if (status === "RUNNING" || status === "STAGED") readyAt = null;
  const statusAt = status && status !== task.status ? { statusAt: new Date() } : {};

  // Who stored it: link to the Horizon user with that email, or keep the name.
  let completion = {};
  if (status === "DONE") {
    const user = completedBy?.includes("@")
      ? await db.user.findUnique({ where: { email: completedBy.trim().toLowerCase() } })
      : null;
    completion = {
      completedAt: new Date(),
      completedById: user?.id ?? null,
      completedByName: user ? null : (completedBy ?? null),
    };
  }

  const updated = await db.task.update({
    where: { id: task.id },
    data: { ...fields, ...(status ? { status } : {}), ...statusAt, readyAt, ...completion },
    include: { completedBy: { select: { name: true } }, app: { select: { name: true } } },
  });
  if (status && status !== task.status) {
    const who = updated.completedBy?.name ?? updated.completedByName;
    await recordTaskEvent(task.id, updated.app.name, status, eventNote(status, fields.result ?? updated.result, who));
  }
  return Response.json(serializeTask(updated));
}

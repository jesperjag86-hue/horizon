import { db } from "@/lib/db";
import { appFromRequest } from "@/lib/apiKey";
import { jsonError, serializeTask, updateTaskSchema } from "@/lib/taskApi";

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

/** PATCH /api/v1/tasks/{externalId} — update fields or move RUNNING → READY. */
export async function PATCH(req: Request, ctx: Ctx) {
  const task = await findTask(req, ctx);
  if (task instanceof Response) return task;
  if (task.status === "DONE") return jsonError(409, "Task is already completed by an employee");

  const body = await req.json().catch(() => null);
  const parsed = updateTaskSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "Invalid body", parsed.error.flatten());

  const { status, ...fields } = parsed.data;
  let readyAt = task.readyAt;
  if (status === "READY" && !readyAt) readyAt = new Date();
  if (status === "RUNNING") readyAt = null;

  const updated = await db.task.update({
    where: { id: task.id },
    data: { ...fields, ...(status ? { status } : {}), readyAt },
  });
  return Response.json(serializeTask(updated));
}

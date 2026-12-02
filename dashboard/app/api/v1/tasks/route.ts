import { db } from "@/lib/db";
import { appFromRequest } from "@/lib/apiKey";
import { createTaskSchema, jsonError, serializeTask } from "@/lib/taskApi";

/**
 * POST /api/v1/tasks
 * Creates a task for the calling AI app. If a task with the same externalId
 * already exists for that app, it is updated instead (idempotent).
 */
export async function POST(req: Request) {
  const app = await appFromRequest(req);
  if (!app) return jsonError(401, "Invalid or missing API key");

  const body = await req.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "Invalid body", parsed.error.flatten());

  const { externalId, status, ...fields } = parsed.data;
  const readyAt = status === "READY" ? new Date() : null;

  const existing = await db.task.findUnique({
    where: { appId_externalId: { appId: app.id, externalId } },
  });
  if (existing?.status === "DONE") {
    return jsonError(409, "Task is already completed by an employee");
  }

  const task = existing
    ? await db.task.update({
        where: { id: existing.id },
        data: {
          ...fields,
          status,
          ...(status !== existing.status ? { statusAt: new Date() } : {}),
          // Keep the original readyAt so the 3-day clock is not reset.
          readyAt: status === "READY" ? (existing.readyAt ?? readyAt) : null,
        },
      })
    : await db.task.create({
        data: { ...fields, externalId, status, statusAt: new Date(), readyAt, appId: app.id },
      });

  return Response.json(serializeTask(task), { status: existing ? 200 : 201 });
}

/** GET /api/v1/tasks — lists the calling app's open tasks. */
export async function GET(req: Request) {
  const app = await appFromRequest(req);
  if (!app) return jsonError(401, "Invalid or missing API key");
  const tasks = await db.task.findMany({
    where: { appId: app.id, status: { not: "DONE" } },
    orderBy: { createdAt: "desc" },
  });
  return Response.json(tasks.map(serializeTask));
}

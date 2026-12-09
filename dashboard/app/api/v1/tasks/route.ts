import { db } from "@/lib/db";
import { appFromRequest } from "@/lib/apiKey";
import { newShortId } from "@/lib/shortId";
import { createTaskSchema, jsonError, serializeTask } from "@/lib/taskApi";
import { eventNote, recordTaskEvent } from "@/lib/taskEvents";

/**
 * The mail handler's open task for a mail ("mail-<id>"), if there is one to take over.
 * Every PDF comes through the mailbox, so its card started there; the AI app that
 * gets the PDF moves that same card on. A mail with several tasks (three invoices)
 * gives its card to the first; the others start new cards.
 */
async function mailCard(mailTask: string | undefined) {
  if (!mailTask) return null;
  const mailApp = await db.aiApp.findUnique({ where: { name: "MAIL" } });
  if (!mailApp) return null;
  const card = await db.task.findUnique({ where: { appId_externalId: { appId: mailApp.id, externalId: mailTask } } });
  return card && card.status !== "DONE" ? card : null;
}

/**
 * POST /api/v1/tasks
 * Creates a task for the calling AI app. If a task with the same externalId
 * already exists for that app, it is updated instead (idempotent). With
 * mailTask, it takes over the card of the mail the PDF came from.
 */
export async function POST(req: Request) {
  const app = await appFromRequest(req);
  if (!app) return jsonError(401, "Invalid or missing API key");

  const body = await req.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "Invalid body", parsed.error.flatten());

  const { externalId, status, mailTask, ...fields } = parsed.data;
  const readyAt = status === "READY" ? new Date() : null;

  const existing = await db.task.findUnique({
    where: { appId_externalId: { appId: app.id, externalId } },
  });
  if (existing?.status === "DONE") {
    return jsonError(409, "Task is already completed by an employee");
  }

  const card = existing ? null : await mailCard(mailTask);
  if (card) {
    // The mail's card becomes this app's task: same card, same arrival time, next column.
    const task = await db.task.update({
      where: { id: card.id },
      data: {
        appId: app.id,
        externalId,
        title: fields.title,
        description: fields.description ?? null,
        result: fields.result ?? null,
        resultUrl: fields.resultUrl ?? null,
        status,
        statusAt: new Date(),
        readyAt,
      },
    });
    await recordTaskEvent(task.id, app.name, status, `took over the mail's card${fields.result ? `: ${fields.result}` : ""}`);
    return Response.json(serializeTask(task), { status: 201 });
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
        data: { ...fields, externalId, shortId: await newShortId(), status, statusAt: new Date(), readyAt, appId: app.id },
      });
  if (!existing || existing.status !== status) await recordTaskEvent(task.id, app.name, status, eventNote(status, fields.result));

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

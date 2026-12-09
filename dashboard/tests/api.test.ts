import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { generateApiKey, hashApiKey } from "@/lib/apiKey";
import { GET as listTasks, POST } from "@/app/api/v1/tasks/route";
import { GET as getTask, PATCH } from "@/app/api/v1/tasks/[externalId]/route";

let key = "";

const req = (method: string, body?: unknown, auth = key) =>
  new Request("http://test/api/v1/tasks", {
    method,
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (externalId: string) => ({ params: Promise.resolve({ externalId }) });

beforeAll(async () => {
  await db.task.deleteMany();
  await db.aiApp.deleteMany();
  key = generateApiKey("HIRO");
  await db.aiApp.create({ data: { name: "HIRO", apiKeyHash: hashApiKey(key) } });
});

describe("AI app API", () => {
  it("rejects missing or wrong keys", async () => {
    expect((await POST(req("POST", { externalId: "x", title: "t" }, ""))).status).toBe(401);
    expect((await POST(req("POST", { externalId: "x", title: "t" }, "hz_wrong"))).status).toBe(401);
  });

  it("validates the body", async () => {
    const res = await POST(req("POST", { title: "no id" }));
    expect(res.status).toBe(400);
  });

  it("creates a running task, then marks it ready", async () => {
    const created = await POST(req("POST", { externalId: "job-1", title: "Screen candidates" }));
    expect(created.status).toBe(201);
    expect((await created.clone().json()).shortId).toMatch(/^[a-z2-9]{4}$/);
    expect((await created.json()).status).toBe("RUNNING");

    const patched = await PATCH(
      req("PATCH", { status: "READY", result: "4 candidates match", resultUrl: "https://example.com/r" }),
      ctx("job-1"),
    );
    const body = await patched.json();
    expect(body.status).toBe("READY");
    expect(body.result).toBe("4 candidates match");
    expect(body.readyAt).not.toBeNull();
  });

  it("re-posting the same externalId updates instead of duplicating, and keeps readyAt", async () => {
    const before = await (await getTask(req("GET"), ctx("job-1"))).json();
    const res = await POST(req("POST", { externalId: "job-1", title: "Renamed", status: "READY" }));
    expect(res.status).toBe(200);
    const after = await res.json();
    expect(after.title).toBe("Renamed");
    expect(after.readyAt).toBe(before.readyAt);
    expect(await db.task.count()).toBe(1);
  });

  it("lists open tasks and 404s unknown ones", async () => {
    expect((await (await listTasks(req("GET"))).json()).map((t: { externalId: string }) => t.externalId)).toContain("job-1");
    expect((await getTask(req("GET"), ctx("nope"))).status).toBe(404);
  });

  it("DONE (result stored in the AI app) completes the task and records who stored it", async () => {
    await POST(req("POST", { externalId: "job-2", title: "b.pdf" }));
    // Not allowed while running: the result must be sent first.
    expect((await PATCH(req("PATCH", { status: "DONE" }), ctx("job-2"))).status).toBe(409);
    // completedBy only makes sense together with DONE.
    expect((await PATCH(req("PATCH", { completedBy: "Anna" }), ctx("job-2"))).status).toBe(400);

    await PATCH(req("PATCH", { status: "READY", result: "Done" }), ctx("job-2"));
    const res = await PATCH(req("PATCH", { status: "DONE", completedBy: "Anna Jensen" }), ctx("job-2"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("DONE");
    expect(body.completedAt).not.toBeNull();
    expect(body.completedBy).toBe("Anna Jensen");

    // Storing twice is refused (the task is already completed).
    expect((await PATCH(req("PATCH", { status: "DONE" }), ctx("job-2"))).status).toBe(409);
  });

  it("links completedBy to the Horizon user with that email", async () => {
    await db.user.upsert({
      where: { email: "peter@example.com" },
      update: {},
      create: { email: "peter@example.com", name: "Peter Holm", passwordHash: "x" },
    });
    await POST(req("POST", { externalId: "job-3", title: "c.pdf", status: "READY", result: "ok" }));
    const body = await (await PATCH(req("PATCH", { status: "DONE", completedBy: "Peter@Example.com" }), ctx("job-3"))).json();
    expect(body.completedBy).toBe("Peter Holm");
    const row = await db.task.findFirstOrThrow({ where: { externalId: "job-3" } });
    expect(row.completedById).not.toBeNull();
    expect(row.completedByName).toBeNull();
  });

  it("follows the pipeline: staged -> running -> ready, and records when each status began", async () => {
    const created = await (await POST(req("POST", { externalId: "job-4", title: "d.pdf", status: "STAGED" }))).json();
    expect(created.status).toBe("STAGED");
    // Not allowed while the AI app is still working on it.
    expect((await PATCH(req("PATCH", { status: "DONE" }), ctx("job-4"))).status).toBe(409);
    await new Promise((r) => setTimeout(r, 5));
    const running = await (await PATCH(req("PATCH", { status: "RUNNING" }), ctx("job-4"))).json();
    expect(running.status).toBe("RUNNING");
    expect(new Date(running.statusAt).getTime()).toBeGreaterThan(new Date(created.statusAt).getTime());
    // Fields without a status change keep the time the status began.
    const renamed = await (await PATCH(req("PATCH", { title: "d2.pdf" }), ctx("job-4"))).json();
    expect(renamed.statusAt).toBe(running.statusAt);
    const ready = await (await PATCH(req("PATCH", { status: "READY", result: "ok" }), ctx("job-4"))).json();
    expect(ready.readyAt).not.toBeNull();
  });

  it("a mail goes mailbox -> processing -> done (routed), or to FAILED until a person handles it", async () => {
    expect((await POST(req("POST", { externalId: "mail-1", title: "Invoice", status: "RECEIVED" }))).status).toBe(201);
    await PATCH(req("PATCH", { status: "PROCESSING" }), ctx("mail-1"));
    const routed = await (await PATCH(req("PATCH", { status: "DONE", result: "Routed to HIRO." }), ctx("mail-1"))).json();
    expect(routed.status).toBe("DONE");
    expect(routed.completedBy).toBeNull(); // routed by the mail handler itself

    await POST(req("POST", { externalId: "mail-2", title: "Scanned", status: "RECEIVED" }));
    const failed = await (await PATCH(req("PATCH", { status: "FAILED", result: "Needs routing" }), ctx("mail-2"))).json();
    expect(failed.status).toBe("FAILED");
    const handled = await (await PATCH(req("PATCH", { status: "DONE", completedBy: "Anna Jensen" }), ctx("mail-2"))).json();
    expect(handled.completedBy).toBe("Anna Jensen");
  });

  it("the AI app takes over the card of the mail the PDF came from", async () => {
    const mailApp = await db.aiApp.upsert({ where: { name: "MAIL" }, update: {}, create: { name: "MAIL", apiKeyHash: "x" } });
    const mail = await db.task.create({
      data: { appId: mailApp.id, externalId: "mail-77", shortId: "m77x", title: "Invoices", status: "PROCESSING", resultUrl: "http://mail/77",
              createdAt: new Date(Date.now() - 60_000) },
    });
    // The first PDF takes the card over: same card, now in Staging for the AI app.
    const first = await (await POST(req("POST", { externalId: "inv-1", title: "a.pdf", status: "STAGED", mailTask: "mail-77" }))).json();
    expect(first.id).toBe(mail.id);
    expect(first.status).toBe("STAGED");
    expect(first.resultUrl).toBeNull();
    expect(new Date(first.createdAt).getTime()).toBe(mail.createdAt.getTime()); // arrived in the mailbox
    expect(first.shortId).toBe(mail.shortId); // the card keeps its id
    // The second PDF of the same mail gets a card of its own.
    const second = await (await POST(req("POST", { externalId: "inv-2", title: "b.pdf", status: "STAGED", mailTask: "mail-77" }))).json();
    expect(second.id).not.toBe(mail.id);
    expect(await db.task.count({ where: { externalId: "mail-77" } })).toBe(0);
  });

  it("records every status change as the task's flow, through the mail card's takeover", async () => {
    expect((await POST(req("POST", { externalId: "mail-90", title: "Renewal", status: "RECEIVED" }))).status).toBe(201);
    await PATCH(req("PATCH", { status: "PROCESSING" }), ctx("mail-90"));
    const mail = await db.task.findFirstOrThrow({ where: { externalId: "mail-90" } });
    await db.task.update({ where: { id: mail.id }, data: { appId: (await db.aiApp.upsert({ where: { name: "MAIL" }, update: {}, create: { name: "MAIL", apiKeyHash: "y" } })).id } });
    const run = await (await POST(req("POST", { externalId: "run-90", title: "a.pdf", status: "STAGED", mailTask: "mail-90" }))).json();
    expect(run.id).toBe(mail.id); // the same card: its flow goes on
    await PATCH(req("PATCH", { status: "RUNNING" }), ctx("run-90"));
    await PATCH(req("PATCH", { status: "RUNNING" }), ctx("run-90")); // no change: no event
    await PATCH(req("PATCH", { status: "READY", result: "3 changes found." }), ctx("run-90"));
    await PATCH(req("PATCH", { status: "DONE", completedBy: "Anna Jensen" }), ctx("run-90"));
    const events = await db.taskEvent.findMany({ where: { taskId: mail.id }, orderBy: { at: "asc" } });
    expect(events.map((e) => e.status)).toEqual(["RECEIVED", "PROCESSING", "STAGED", "RUNNING", "READY", "DONE"]);
    expect(events.map((e) => e.app)).toEqual(["HIRO", "HIRO", "HIRO", "HIRO", "HIRO", "HIRO"]);
    expect(events[2].note).toBe("took over the mail's card");
    expect(events[4].note).toBe("3 changes found.");
    expect(events[5].note).toBe("by Anna Jensen");
    await db.task.delete({ where: { id: mail.id } });
    expect(await db.taskEvent.count({ where: { taskId: mail.id } })).toBe(0); // they go with the task
  });

  it("rejects unknown statuses", async () => {
    expect((await POST(req("POST", { externalId: "x-1", title: "x", status: "WAITING" }))).status).toBe(400);
  });

  it("refuses to change a task an employee completed", async () => {
    await db.task.updateMany({ where: { externalId: "job-1" }, data: { status: "DONE", completedAt: new Date() } });
    expect((await PATCH(req("PATCH", { title: "x" }), ctx("job-1"))).status).toBe(409);
    expect((await POST(req("POST", { externalId: "job-1", title: "x" }))).status).toBe(409);
  });
});

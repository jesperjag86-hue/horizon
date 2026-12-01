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

  it("refuses to change a task an employee completed", async () => {
    await db.task.updateMany({ where: { externalId: "job-1" }, data: { status: "DONE", completedAt: new Date() } });
    expect((await PATCH(req("PATCH", { title: "x" }), ctx("job-1"))).status).toBe(409);
    expect((await POST(req("POST", { externalId: "job-1", title: "x" }))).status).toBe(409);
  });
});

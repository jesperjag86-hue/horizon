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
    expect(await (await listTasks(req("GET"))).json()).toHaveLength(1);
    expect((await getTask(req("GET"), ctx("nope"))).status).toBe(404);
  });

  it("refuses to change a task an employee completed", async () => {
    await db.task.updateMany({ data: { status: "DONE", completedAt: new Date() } });
    expect((await PATCH(req("PATCH", { title: "x" }), ctx("job-1"))).status).toBe(409);
    expect((await POST(req("POST", { externalId: "job-1", title: "x" }))).status).toBe(409);
  });
});

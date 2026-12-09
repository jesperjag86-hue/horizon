import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  callDemoApp,
  demoApps,
  demoEvents,
  demoNewTask,
  fastForwardDemo,
  resetDemo,
} from "@/lib/demoServer";

const DAY = 24 * 60 * 60 * 1000;

/** A fake fetch that answers like the AI apps' demo endpoints, and records the calls. */
function fakeApps(replies: Record<string, { status: number; body?: unknown } | "down">) {
  const calls: { url: string; method: string; token: string | null }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? "GET", token: headers.get("x-demo-token") });
    const app = Object.keys(replies).find((k) => url.startsWith(k));
    const reply = app ? replies[app] : "down";
    if (reply === "down") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

beforeEach(async () => {
  process.env.AI_APPS = "HIRO=http://hiro.test, HIPPO=http://hippo.test/ , HORSE=http://horse.test";
  process.env.DEMO_CONTROL_TOKEN = "secret";
  await db.task.deleteMany();
  for (const name of ["HIRO", "HIPPO", "HORSE"]) {
    await db.aiApp.upsert({ where: { name }, update: {}, create: { name, apiKeyHash: `test-${name}` } });
  }
});

afterEach(() => {
  delete process.env.AI_APPS;
  delete process.env.DEMO_CONTROL_TOKEN;
});

describe("demo mode: Horizon passes the demo controls on to the AI apps", () => {
  it("reads AI_APPS (DEMO_AI_APPS is its old name)", () => {
    expect(demoApps()).toEqual([
      { name: "HIRO", url: "http://hiro.test" },
      { name: "HIPPO", url: "http://hippo.test" },
      { name: "HORSE", url: "http://horse.test" },
    ]);
    expect(demoApps("")).toEqual([]);
  });

  it("sends the token, and reports apps that are down or misconfigured", async () => {
    const { calls, fetchFn } = fakeApps({
      "http://hiro.test": { status: 200, body: { app: "HIRO", paused: true } },
      "http://hippo.test": { status: 403 },
      "http://horse.test": "down",
    });
    const [hiro, hippo, horse] = demoApps();
    expect(await callDemoApp(hiro, "pause", { fetchFn })).toEqual({
      app: "HIRO", url: "http://hiro.test", ok: true, paused: true, started: undefined,
    });
    expect(await callDemoApp(hippo, "status", { fetchFn })).toMatchObject({ ok: false, error: "wrong DEMO_CONTROL_TOKEN" });
    expect(await callDemoApp(horse, "status", { fetchFn })).toMatchObject({ ok: false, error: "not reachable" });
    expect(calls[0]).toEqual({ url: "http://hiro.test/demo/pause", method: "POST", token: "secret" });
    expect(calls[1].method).toBe("GET");
  });

  it("new task: always a new mail in the mail handler, never a PDF straight to an AI app", async () => {
    process.env.AI_APPS += ",MAIL=http://mail.test";
    const { calls, fetchFn } = fakeApps({
      "http://mail.test": { status: 200, body: { started: "Invoice from Fjordtech ApS" } },
      "http://hiro.test": { status: 200, body: {} },
    });
    const reply = await demoNewTask({ fetchFn });
    expect(reply).toMatchObject({ app: "MAIL", started: "Invoice from Fjordtech ApS" });
    expect(calls.map((c) => c.url)).toEqual(["http://mail.test/demo/new-task"]);
  });

  it("new task: nothing happens without a mail handler", async () => {
    const { calls, fetchFn } = fakeApps({ "http://hiro.test": { status: 200, body: {} } });
    expect(await demoNewTask({ fetchFn })).toBeNull();
    expect(calls).toEqual([]);
  });

  it("reset empties Horizon's board, creates the demo accounts and resets every app", async () => {
    const app = await db.aiApp.findFirstOrThrow();
    await db.task.create({ data: { appId: app.id, externalId: "old", title: "old.pdf", status: "READY" } });
    const { calls, fetchFn } = fakeApps({
      "http://hiro.test": { status: 200, body: { started: ["x.pdf (ready)"] } },
      "http://hippo.test": { status: 200, body: { started: [] } },
      "http://horse.test": { status: 200, body: { started: [] } },
    });
    const replies = await resetDemo({ fetchFn });
    expect(replies.every((r) => r.ok)).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([
      "http://hiro.test/demo/reset",
      "http://hippo.test/demo/reset",
      "http://horse.test/demo/reset",
    ]);
    expect(await db.task.count()).toBe(0);
    expect(await db.user.count({ where: { email: { endsWith: "@horizon.demo" } } })).toBe(3);
  });
});

describe("demo mode: fast-forward and pop-up messages", () => {
  it("fast-forward makes tasks a day older but keeps running tasks' start time", async () => {
    const app = await db.aiApp.findFirstOrThrow();
    const now = Date.now();
    await db.task.create({ data: { appId: app.id, externalId: "r", title: "r.pdf", status: "RUNNING" } });
    const ready = await db.task.create({
      data: { appId: app.id, externalId: "g", title: "g.pdf", status: "READY", readyAt: new Date(now - 2.5 * DAY) },
    });
    const before = await db.task.findMany();
    await fastForwardDemo(DAY);
    const after = new Map((await db.task.findMany()).map((t) => [t.id, t]));
    for (const t of before) {
      const shift = t.createdAt.getTime() - after.get(t.id)!.createdAt.getTime();
      expect(shift).toBe(t.status === "RUNNING" ? 0 : DAY); // still in the pipeline: unchanged
    }
    expect(now - after.get(ready.id)!.readyAt!.getTime()).toBeGreaterThan(3 * DAY); // now overdue
  });

  it("reports what the AI apps did since the last check", async () => {
    const app = await db.aiApp.findFirstOrThrow({ where: { name: "HIRO" } });
    const since = new Date(Date.now() - 1000);
    await db.task.create({
      data: {
        appId: app.id, externalId: "e1", title: "a.pdf", status: "DONE", completedByName: "Anna Jensen",
        createdAt: new Date(Date.now() - 600), readyAt: new Date(Date.now() - 400), completedAt: new Date(Date.now() - 200),
      },
    });
    await db.task.create({
      data: { appId: app.id, externalId: "e0", title: "old.pdf", status: "READY", createdAt: new Date(Date.now() - DAY), readyAt: new Date(Date.now() - DAY) },
    });
    expect(await demoEvents(since)).toEqual([
      "HIRO received: a.pdf",
      "HIRO finished: a.pdf",
      "Stored in HIRO by Anna Jensen: a.pdf",
    ]);
  });
});

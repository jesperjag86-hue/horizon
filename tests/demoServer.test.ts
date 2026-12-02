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
  process.env.DEMO_AI_APPS = "HIRO=http://hiro.test, HIPPO=http://hippo.test/ , HORSE=http://horse.test";
  process.env.DEMO_CONTROL_TOKEN = "secret";
  await db.task.deleteMany();
  for (const name of ["HIRO", "HIPPO", "HORSE"]) {
    await db.aiApp.upsert({ where: { name }, update: {}, create: { name, apiKeyHash: `test-${name}` } });
  }
});

afterEach(() => {
  delete process.env.DEMO_AI_APPS;
  delete process.env.DEMO_CONTROL_TOKEN;
});

describe("demo mode: Horizon passes the demo controls on to the AI apps", () => {
  it("reads DEMO_AI_APPS", () => {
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

  it("new task: tries the next app when one is down or has no room", async () => {
    const { calls, fetchFn } = fakeApps({
      "http://hiro.test": "down",
      "http://hippo.test": { status: 200, body: { started: null } },
      "http://horse.test": { status: 200, body: { started: "a_2025.pdf vs a_2026.pdf" } },
    });
    const reply = await demoNewTask(() => 0.5, { fetchFn }); // keeps the configured order
    expect(reply).toMatchObject({ app: "HORSE", started: "a_2025.pdf vs a_2026.pdf" });
    expect(calls.map((c) => c.url)).toEqual([
      "http://hiro.test/demo/new-task",
      "http://hippo.test/demo/new-task",
      "http://horse.test/demo/new-task",
    ]);
  });

  it("reset empties Horizon's board, creates the demo accounts and resets every app", async () => {
    const app = await db.aiApp.findFirstOrThrow();
    await db.task.create({ data: { appId: app.id, externalId: "old", title: "old.pdf", status: "READY" } });
    const { calls, fetchFn } = fakeApps({
      "http://hiro.test": { status: 200, body: { started: ["x.pdf (ready)"] } },
      "http://hippo.test": { status: 200, body: { started: [] } },
      "http://horse.test": { status: 200, body: { started: [] } },
    });
    const replies = await resetDemo({ fetchFn }, { waitMs: 0 });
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

describe("demo mode: the starting board after a reset", () => {
  it("backdates the apps' starting tasks so the demo story works", async () => {
    // Fake apps that, like the real ones, send their starting tasks to Horizon when reset.
    const created: Record<string, { status: string; done?: boolean }> = {
      HIRO: { status: "READY" }, HORSE: { status: "READY" }, HIPPO: { status: "DONE" },
    };
    const fetchFn = (async (url: string) => {
      const name = ["HIRO", "HIPPO", "HORSE"].find((n) => url.includes(n.toLowerCase()))!;
      const app = await db.aiApp.findUniqueOrThrow({ where: { name } });
      const now = new Date();
      const st = created[name].status;
      await db.task.create({
        data: {
          appId: app.id, externalId: `${name}-start`, title: `${name}.pdf`, status: st,
          readyAt: now, completedAt: st === "DONE" ? now : null,
        },
      });
      return new Response(JSON.stringify({ started: [`${name}.pdf (${st === "DONE" ? "completed" : "ready"})`] }));
    }) as unknown as typeof fetch;

    await resetDemo({ fetchFn }, { waitMs: 2000 });
    const tasks = Object.fromEntries((await db.task.findMany({ include: { app: true } })).map((t) => [t.app.name, t]));
    const daysAgo = (d: Date | null) => Math.round((Date.now() - d!.getTime()) / DAY);
    expect(daysAgo(tasks.HIRO.readyAt)).toBe(4); // overdue (red)
    expect(daysAgo(tasks.HORSE.readyAt)).toBe(1); // red after two fast-forwards
    expect(daysAgo(tasks.HIPPO.readyAt)).toBe(3);
    expect(daysAgo(tasks.HIPPO.completedAt)).toBe(2);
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
      expect(shift).toBe(t.status === "RUNNING" ? 0 : DAY);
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
      "HIRO started: a.pdf",
      "HIRO finished: a.pdf",
      "Stored in HIRO by Anna Jensen: a.pdf",
    ]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { groupIntoColumns } from "@/lib/board";
import { demoRunMs } from "@/lib/demoData";
import { DEMO_PREFIX, demoTick, fastForwardDemo, resetDemo, setDemoPaused, storeDemoResult } from "@/lib/demoServer";

const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await db.task.deleteMany();
  setDemoPaused(false);
});

describe("demo mode simulator", () => {
  it("reset creates the starting board and the demo accounts", async () => {
    await resetDemo();
    const tasks = await db.task.findMany({ include: { completedBy: true } });
    expect(tasks.filter((t) => t.status === "RUNNING").every((t) => t.result === null)).toBe(true);
    const g = groupIntoColumns(tasks.map((t) => ({ ...t, completedBy: t.completedBy?.name })));
    expect([g.red.length, g.green.length, g.orange.length, g.grey.length]).toEqual([1, 2, 2, 1]);
    expect(g.grey[0].completedBy).toBe("Peter Holm");
    expect(tasks.every((t) => t.externalId.startsWith(DEMO_PREFIX))).toBe(true);
    expect(await db.user.count({ where: { email: { endsWith: "@horizon.demo" } } })).toBe(3);
  });

  it("finishes fake jobs whose time is up, but never tasks from real AI apps", async () => {
    await resetDemo();
    const app = await db.aiApp.findFirstOrThrow();
    await db.task.create({ data: { appId: app.id, externalId: "real-job-1", title: "Real job", status: "RUNNING" } });

    const later = Date.now() + 60_000; // every fake job is done by now
    const events = await demoTick(later);
    expect(events.filter((e) => e.includes("finished"))).toHaveLength(2);

    // Finished fake jobs now carry their result; the real job does not get one.
    const finished = await db.task.findMany({ where: { status: "READY", readyAt: { gte: new Date(later) } } });
    expect(finished).toHaveLength(2);
    expect(finished.every((t) => t.result && t.result.length > 0)).toBe(true);

    const stillRunning = await db.task.findMany({ where: { status: "RUNNING" } });
    expect(stillRunning.map((t) => t.externalId)).toContain("real-job-1");
    expect(stillRunning.some((t) => t.externalId.startsWith(DEMO_PREFIX) && t.title !== "Real job"
      && Date.now() - t.createdAt.getTime() > demoRunMs(t.id))).toBe(false);
  });

  it("storing a result in the fake AI app completes the task", async () => {
    await resetDemo();
    const ready = await db.task.findFirstOrThrow({ where: { status: "READY" }, include: { app: true } });
    expect(ready.resultUrl).toBe(`/demo/apps/${ready.app.name.toLowerCase()}/${ready.externalId}`);
    const anna = await db.user.findUniqueOrThrow({ where: { email: "anna@horizon.demo" } });

    expect(await storeDemoResult(ready.app.name, ready.externalId, anna.id)).toBe(true);
    const done = await db.task.findUniqueOrThrow({ where: { id: ready.id } });
    expect(done.status).toBe("DONE");
    expect(done.completedById).toBe(anna.id);
    // Storing again does nothing.
    expect(await storeDemoResult(ready.app.name, ready.externalId, anna.id)).toBe(false);
  });

  it("does nothing while paused", async () => {
    await resetDemo();
    setDemoPaused(true);
    expect(await demoTick(Date.now() + 60_000)).toEqual([]);
    expect(await db.task.count({ where: { status: "RUNNING" } })).toBe(2);
  });

  it("fast-forward makes tasks a day older but keeps running jobs' progress", async () => {
    await resetDemo();
    const before = await db.task.findMany();
    await fastForwardDemo(DAY);
    const after = new Map((await db.task.findMany()).map((t) => [t.id, t]));
    for (const t of before) {
      const a = after.get(t.id)!;
      const shift = t.createdAt.getTime() - a.createdAt.getTime();
      expect(shift).toBe(t.status === "RUNNING" ? 0 : DAY);
      if (t.readyAt) expect(t.readyAt.getTime() - a.readyAt!.getTime()).toBe(DAY);
    }
    // The 1-day-old ready task is now 2 days old: still green. Twice more → red.
    await fastForwardDemo(DAY);
    const g = groupIntoColumns(await db.task.findMany());
    expect(g.red.length).toBe(2);
  });
});

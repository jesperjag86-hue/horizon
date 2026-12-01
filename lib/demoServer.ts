/**
 * Server side of the real app's demo mode: demo accounts and the built-in
 * fake HIRO / HIPPO / HORSE. Only called when isDemoMode() is true.
 *
 * Fake tasks have an externalId starting with "demo-". The simulator only
 * ever finishes those; tasks sent by real AI apps through the API are left alone.
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { generateApiKey, hashApiKey } from "./apiKey";
import { AI_APPS, type AiAppName } from "./constants";
import {
  DEMO_MAX_OPEN,
  DEMO_NEW_TASK_PER_SECOND,
  DEMO_PASSWORD,
  DEMO_USERS,
  demoRunMs,
  initialDemoTasks,
  demoResultFor,
  randomDemoJob,
  type DemoUser,
} from "./demoData";

export const DEMO_PREFIX = "demo-";
const DAY = 24 * 60 * 60 * 1000;

// In-memory simulator state (one dev server process).
const g = globalThis as unknown as { __horizonDemo?: { paused: boolean; lastTick: number } };
const sim = (g.__horizonDemo ??= { paused: false, lastTick: 0 });

export const isDemoPaused = () => sim.paused;
export function setDemoPaused(paused: boolean) {
  sim.paused = paused;
}

/** Creates the demo account if needed. Its password is "demo", like in the stand-alone demo. */
export async function ensureDemoUser(u: DemoUser) {
  const existing = await db.user.findUnique({ where: { email: u.email } });
  if (existing) return existing;
  return db.user.create({
    data: { email: u.email, name: u.name, role: u.role, passwordHash: await bcrypt.hash(DEMO_PASSWORD, 10) },
  });
}

/** Ids of the three AI apps, creating them (with an unused random key) if they are missing. */
async function appIds(): Promise<Record<AiAppName, string>> {
  const ids = {} as Record<AiAppName, string>;
  for (const name of AI_APPS) {
    const app =
      (await db.aiApp.findUnique({ where: { name } })) ??
      (await db.aiApp.create({ data: { name, apiKeyHash: hashApiKey(generateApiKey(name)) } }));
    ids[name] = app.id;
  }
  return ids;
}

const newExternalId = () => DEMO_PREFIX + randomBytes(8).toString("hex");

/** The fake AI app's result page for a demo task (stands in for the real app's URL). */
export const demoAppUrl = (app: string, externalId: string) => `/demo/apps/${app.toLowerCase()}/${externalId}`;

/** A fake AI app starts a new task. Returns the toast message. */
export async function createDemoTask(app?: AiAppName): Promise<string> {
  const onBoard = await db.task.findMany({ select: { title: true, status: true } });
  const busy = new Set(onBoard.filter((t) => t.status !== "DONE").map((t) => t.title));
  const job = randomDemoJob(app, Math.random, busy, new Set(onBoard.map((t) => t.title)));
  const ids = await appIds();
  const externalId = newExternalId();
  await db.task.create({
    data: {
      appId: ids[job.app],
      externalId,
      resultUrl: demoAppUrl(job.app, externalId),
      title: job.title,
      description: job.task,
      status: "RUNNING", // no result yet: it is added when the fake job finishes
    },
  });
  return `${job.app} started: ${job.title}`;
}

/**
 * One step of the fake AI apps: finish fake jobs whose time is up and
 * sometimes start a new one. Returns toast messages for what happened.
 */
export async function demoTick(now: number = Date.now()): Promise<string[]> {
  const events: string[] = [];
  // Scale the new-task chance by the time since the last tick, so several
  // open browser tabs do not create more tasks.
  const elapsedSec = sim.lastTick ? Math.min(5, (now - sim.lastTick) / 1000) : 1;
  sim.lastTick = now;
  if (sim.paused) return events;

  const running = await db.task.findMany({
    where: { status: "RUNNING", externalId: { startsWith: DEMO_PREFIX } },
    include: { app: true },
  });
  for (const t of running) {
    if (now - t.createdAt.getTime() < demoRunMs(t.id)) continue;
    const { count } = await db.task.updateMany({
      where: { id: t.id, status: "RUNNING" },
      data: { status: "READY", readyAt: new Date(now), result: demoResultFor(t.app.name, t.title) },
    });
    if (count) events.push(`${t.app.name} finished: ${t.title}`);
  }

  const open = await db.task.count({ where: { status: { not: "DONE" } } });
  if (open < DEMO_MAX_OPEN && Math.random() < DEMO_NEW_TASK_PER_SECOND * elapsedSec) {
    events.push(await createDemoTask());
  }
  return events;
}

/**
 * "Fast-forward 1 day": makes every task one day older, which has the same
 * effect as moving the clock forward. Running tasks keep their progress.
 */
export async function fastForwardDemo(ms: number = DAY) {
  const tasks = await db.task.findMany();
  const back = (d: Date | null) => (d ? new Date(d.getTime() - ms) : null);
  await db.$transaction(
    tasks.map((t) =>
      db.task.update({
        where: { id: t.id },
        data: {
          createdAt: t.status === "RUNNING" ? t.createdAt : back(t.createdAt)!,
          readyAt: back(t.readyAt),
          completedAt: back(t.completedAt),
        },
      }),
    ),
  );
}

/** "Reset demo": deletes ALL tasks and restores the demo's starting board. */
export async function resetDemo(now: number = Date.now()) {
  const ids = await appIds();
  for (const u of DEMO_USERS) await ensureDemoUser(u); // "Peter Holm" completed one starting task
  const users = new Map<string, string>();
  for (const u of await db.user.findMany()) users.set(u.name, u.id);

  await db.task.deleteMany();
  for (const t of initialDemoTasks(now)) {
    const externalId = newExternalId();
    await db.task.create({
      data: {
        appId: ids[t.app],
        externalId,
        resultUrl: demoAppUrl(t.app, externalId),
        title: t.title,
        description: t.description,
        result: t.result,
        status: t.status,
        createdAt: new Date(t.createdAt),
        readyAt: t.readyAt ? new Date(t.readyAt) : null,
        completedAt: t.completedAt ? new Date(t.completedAt) : null,
        completedById: t.completedBy ? (users.get(t.completedBy) ?? null) : null,
      },
    });
  }
  sim.paused = false;
}

/**
 * The employee pressed "Store" in the fake AI app. A real AI app would call
 * PATCH /api/v1/tasks/<externalId> with {"status":"DONE"} instead.
 * Returns false if the task was not ready (e.g. already stored).
 */
export async function storeDemoResult(appName: string, externalId: string, userId: string): Promise<boolean> {
  const app = await db.aiApp.findUnique({ where: { name: appName } });
  if (!app) return false;
  const { count } = await db.task.updateMany({
    where: { appId: app.id, externalId, status: "READY" },
    data: { status: "DONE", completedAt: new Date(), completedById: userId, completedByName: null },
  });
  return count > 0;
}

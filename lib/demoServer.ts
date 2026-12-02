/**
 * Server side of Horizon's demo mode (DEMO_MODE=true).
 *
 * Demo mode uses the real flow: the AI applications (HIRO, HIPPO, HORSE in
 * ai-applications/) run in their own demo mode, feed themselves sample PDFs,
 * read them with the dummy reader, and report the tasks to Horizon through
 * the normal API. Horizon adds the conveniences:
 *   - one-click demo logins (demo accounts, below)
 *   - demo controls, which it passes on to the AI apps (pause, new task, reset)
 *   - fast-forward, which only shifts dates in Horizon's own database
 *
 * The AI apps are found through DEMO_AI_APPS, e.g.
 *   DEMO_AI_APPS="HIRO=http://localhost:8001,HIPPO=http://localhost:8002,HORSE=http://localhost:8003"
 * and authenticate Horizon's calls with the shared DEMO_CONTROL_TOKEN.
 */
import bcrypt from "bcryptjs";
import { db } from "./db";
import { DEMO_PASSWORD, DEMO_USERS, type DemoUser } from "./demoData";

const DAY = 24 * 60 * 60 * 1000;

// ---------- Demo accounts ----------

/** Creates the demo account if needed. Its password is "demo", like in the stand-alone demo. */
export async function ensureDemoUser(u: DemoUser) {
  const existing = await db.user.findUnique({ where: { email: u.email } });
  if (existing) return existing;
  return db.user.create({
    data: { email: u.email, name: u.name, role: u.role, passwordHash: await bcrypt.hash(DEMO_PASSWORD, 10) },
  });
}

export async function ensureDemoUsers() {
  for (const u of DEMO_USERS) await ensureDemoUser(u);
}

// ---------- The AI apps' demo controls ----------

export type DemoApp = { name: string; url: string };

/** Parses DEMO_AI_APPS ("HIRO=http://localhost:8001,HIPPO=..."). */
export function demoApps(raw: string | undefined = process.env.DEMO_AI_APPS): DemoApp[] {
  return (raw ?? "")
    .split(/[,;]/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [name, ...rest] = entry.split("=");
      return { name: name.trim().toUpperCase(), url: rest.join("=").trim().replace(/\/+$/, "") };
    })
    .filter((a) => a.name && a.url);
}

export type DemoAppReply = {
  app: string;
  url?: string;
  ok: boolean;
  paused?: boolean;
  started?: string | string[] | null;
  error?: string;
};

type Action = "status" | "pause" | "resume" | "new-task" | "reset";

/** Sends one demo control to one AI app. Never throws: a down app gives ok=false. */
export async function callDemoApp(
  app: DemoApp,
  action: Action,
  { timeoutMs = 4000, fetchFn = fetch }: { timeoutMs?: number; fetchFn?: typeof fetch } = {},
): Promise<DemoAppReply> {
  try {
    const res = await fetchFn(`${app.url}/demo/${action}`, {
      method: action === "status" ? "GET" : "POST",
      headers: { "x-demo-token": process.env.DEMO_CONTROL_TOKEN ?? "" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) {
      const reason =
        res.status === 403 ? "wrong DEMO_CONTROL_TOKEN" : res.status === 404 ? "not in demo mode" : `HTTP ${res.status}`;
      return { app: app.name, url: app.url, ok: false, error: reason };
    }
    const body = (await res.json()) as { paused?: boolean; started?: string | string[] | null };
    return { app: app.name, url: app.url, ok: true, paused: body.paused, started: body.started };
  } catch {
    return { app: app.name, url: app.url, ok: false, error: "not reachable" };
  }
}

export function callAllDemoApps(action: Action, options?: Parameters<typeof callDemoApp>[2]) {
  return Promise.all(demoApps().map((app) => callDemoApp(app, action, options)));
}

/** "New task now": asks a random AI app for a sample; tries the others if it has no room. */
export async function demoNewTask(
  rand: () => number = Math.random,
  options?: Parameters<typeof callDemoApp>[2],
): Promise<DemoAppReply | null> {
  const apps = [...demoApps()].sort(() => rand() - 0.5);
  for (const app of apps) {
    const reply = await callDemoApp(app, "new-task", options);
    if (reply.ok && reply.started) return reply;
  }
  return null;
}

/**
 * "Reset demo": empties Horizon's board, then every AI app starts its sample
 * tasks again. Once they have arrived, a few are backdated so the board tells
 * the same story as the stand-alone demo: one task overdue (red), one ready for
 * a day (red after two fast-forwards), and one completed two days ago.
 */
export async function resetDemo(
  options?: Parameters<typeof callDemoApp>[2],
  { waitMs = 8000 }: { waitMs?: number } = {},
) {
  await ensureDemoUsers(); // the AI apps report tasks as completed by Peter Holm
  await db.task.deleteMany();
  const replies = await callAllDemoApps("reset", { timeoutMs: 15000, ...options });
  // Each app lists its starting tasks as "<file> (ready|completed|running)". The
  // finished ones are sent to Horizon in the background: wait for them, then age them.
  const finished = replies
    .flatMap((r) => (Array.isArray(r.started) ? r.started : []))
    .filter((s) => !s.endsWith("(running)")).length;
  const until = Date.now() + waitMs;
  while (Date.now() < until && (await db.task.count({ where: { status: { not: "RUNNING" } } })) < finished) {
    await new Promise((r) => setTimeout(r, 250));
  }
  await backdateStartBoard();
  return replies;
}

const AGE: Record<string, { status: string; days: number }> = {
  HIRO: { status: "READY", days: 4 }, // overdue
  HORSE: { status: "READY", days: 1 }, // overdue after two fast-forwards
  HIPPO: { status: "DONE", days: 3 }, // ready three days ago, completed two days ago
};

async function backdateStartBoard() {
  for (const [appName, { status, days }] of Object.entries(AGE)) {
    const t = await db.task.findFirst({ where: { status, app: { name: appName } }, orderBy: { createdAt: "asc" } });
    if (!t) continue;
    const shift = days * DAY;
    await db.task.update({
      where: { id: t.id },
      data: {
        createdAt: new Date(t.createdAt.getTime() - shift - 3600_000),
        readyAt: t.readyAt ? new Date(t.readyAt.getTime() - shift) : null,
        completedAt: t.completedAt ? new Date(t.completedAt.getTime() - shift + DAY) : null,
      },
    });
  }
}

// ---------- Fast-forward (Horizon only) ----------

/**
 * "Fast-forward 1 day": makes every task one day older, which has the same
 * effect as moving the clock forward. Running tasks keep their start time.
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

// ---------- Pop-up messages ----------

/**
 * What happened since `since`, for the pop-up messages on the board:
 * tasks the AI apps started, finished, and results that were stored.
 */
export async function demoEvents(since: Date): Promise<string[]> {
  const tasks = await db.task.findMany({
    where: { OR: [{ createdAt: { gt: since } }, { readyAt: { gt: since } }, { completedAt: { gt: since } }] },
    include: { app: true, completedBy: { select: { name: true } } },
  });
  const events: { at: number; text: string }[] = [];
  for (const t of tasks) {
    if (t.createdAt > since) events.push({ at: t.createdAt.getTime(), text: `${t.app.name} started: ${t.title}` });
    if (t.readyAt && t.readyAt > since) events.push({ at: t.readyAt.getTime(), text: `${t.app.name} finished: ${t.title}` });
    if (t.completedAt && t.completedAt > since) {
      const who = t.completedBy?.name ?? t.completedByName;
      events.push({ at: t.completedAt.getTime(), text: `Stored in ${t.app.name}${who ? ` by ${who}` : ""}: ${t.title}` });
    }
  }
  return events.sort((a, b) => a.at - b.at).map((e) => e.text);
}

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
import { IN_FLIGHT } from "./constants";
import { db } from "./db";
import { DEMO_PASSWORD, DEMO_USERS, type DemoUser } from "./demoData";

const DAY = 24 * 60 * 60 * 1000;

// ---------- Demo accounts ----------

/** Creates the demo account if needed. Its password is "demo". */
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

/** Parses AI_APPS ("HIRO=http://hiro-runs:8001,HIPPO=..."): where Horizon reaches each app's run
 * service, for the demo controls and for "Show the flow". DEMO_AI_APPS is its old name. */
export function demoApps(raw: string | undefined = process.env.AI_APPS ?? process.env.DEMO_AI_APPS): DemoApp[] {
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

/**
 * "New task now": every PDF the AI apps work on comes through the mailbox, so a
 * new task starts as a new mail in the mail handler (MAIL in DEMO_AI_APPS).
 */
export async function demoNewTask(options?: Parameters<typeof callDemoApp>[2]): Promise<DemoAppReply | null> {
  const mail = demoApps().find((a) => a.name === "MAIL");
  if (!mail) return null;
  const reply = await callDemoApp(mail, "new-task", options);
  return reply.ok && reply.started ? reply : null;
}

/**
 * "Reset demo": empties Horizon's board and resets every app. The AI apps
 * forget their work; the mail handler empties its mailbox and sends the
 * starting mails, which reach the AI apps (and the board) through the mailbox.
 */
export async function resetDemo(options?: Parameters<typeof callDemoApp>[2]) {
  await ensureDemoUsers();
  await db.task.deleteMany();
  return callAllDemoApps("reset", { timeoutMs: 15000, ...options });
}

// ---------- Fast-forward (Horizon only) ----------

/**
 * "Fast-forward 1 day": makes every task one day older, which has the same
 * effect as moving the clock forward. Tasks still in the pipeline (mailbox to
 * running) keep their times: the mail handler and the AI apps move them on.
 */
export async function fastForwardDemo(ms: number = DAY) {
  const tasks = await db.task.findMany({ where: { status: { notIn: [...IN_FLIGHT] } }, include: { events: true } });
  const back = (d: Date | null) => (d ? new Date(d.getTime() - ms) : null);
  await db.$transaction([
    // Their flow's events move with them, so "Show the flow" stays in order.
    ...tasks.flatMap((t) => t.events.map((e) => db.taskEvent.update({ where: { id: e.id }, data: { at: back(e.at)! } }))),
    ...tasks.map((t) =>
      db.task.update({
        where: { id: t.id },
        data: {
          createdAt: back(t.createdAt)!,
          statusAt: back(t.statusAt)!,
          readyAt: back(t.readyAt),
          completedAt: back(t.completedAt),
        },
      }),
    ),
  ]);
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
    const mail = t.app.name === "MAIL";
    const tag = t.shortId ? `#${t.shortId} ` : "";
    if (t.createdAt > since) {
      events.push({ at: t.createdAt.getTime(), text: `${tag}${mail ? `New mail: ${t.title}` : `${t.app.name} received: ${t.title}`}` });
    }
    if (t.readyAt && t.readyAt > since) events.push({ at: t.readyAt.getTime(), text: `${tag}${t.app.name} finished: ${t.title}` });
    if (t.completedAt && t.completedAt > since) {
      const who = t.completedBy?.name ?? t.completedByName;
      const text = mail
        ? who ? `Mail handled by ${who}: ${t.title}` : `Mail routed: ${t.title}`
        : `Stored in ${t.app.name}${who ? ` by ${who}` : ""}: ${t.title}`;
      events.push({ at: t.completedAt.getTime(), text: tag + text });
    }
  }
  return events.sort((a, b) => a.at - b.at).map((e) => e.text);
}

"use server";

import { AuthError } from "next-auth";
import { revalidatePath } from "next/cache";
import { auth, signIn } from "@/auth";
import { isDemoMode, mayUseDemoControls } from "@/lib/demoMode";
import {
  callAllDemoApps,
  demoApps,
  demoEvents,
  demoNewTask,
  fastForwardDemo,
  resetDemo,
  type DemoAppReply,
} from "@/lib/demoServer";

/** Every demo action needs the demo controls on, and a logged-in user who may use them. */
async function requireDemo() {
  const session = await auth();
  if (!session?.user) throw new Error("Not logged in");
  if (!mayUseDemoControls(session.user.role)) throw new Error("The demo controls are off for you");
}

function refreshPages() {
  revalidatePath("/");
  revalidatePath("/tasks/[id]", "page");
}

export type DemoPulse = {
  events: string[];
  apps: DemoAppReply[];
  /** The mail handler's page as the browser reaches it (DEMO_MAILBOX_URL); null when it has none. */
  mailboxUrl: string | null;
  configured: boolean;
  paused: boolean;
  now: string;
};

/**
 * Called every few seconds by the board: what happened since the last call
 * (for the pop-up messages), and whether the AI apps are reachable.
 */
export async function demoPulse(since: string | null): Promise<DemoPulse> {
  await requireDemo();
  const now = new Date();
  const events = since ? await demoEvents(new Date(since)) : [];
  const apps = await callAllDemoApps("status", { timeoutMs: 1500 });
  return {
    events,
    apps,
    configured: demoApps().length > 0,
    mailboxUrl: process.env.DEMO_MAILBOX_URL || null,
    paused: apps.some((a) => a.ok) && apps.filter((a) => a.ok).every((a) => a.paused),
    now: now.toISOString(),
  };
}

/** "Log in as demo user": no password needed. Returns an error message on failure. */
export async function demoLogin(email: string): Promise<string | undefined> {
  if (!isDemoMode()) return "Demo mode is off.";
  try {
    await signIn("demo", { email, redirectTo: "/" });
  } catch (err) {
    if (err instanceof AuthError) return "Demo login failed.";
    throw err; // the redirect after a successful login is thrown as an error
  }
}

/** A new mail arrives in the mail handler; it routes the PDFs to the right AI app. */
export async function newDemoTask(): Promise<string> {
  await requireDemo();
  const reply = await demoNewTask();
  if (!reply) return "The mail handler (MAIL) is not running, so no new mail could arrive.";
  return `New mail: ${reply.started}`;
}

/** Pauses or resumes the AI apps. Returns the new paused state. */
export async function setDemoPaused(paused: boolean): Promise<boolean> {
  await requireDemo();
  const replies = await callAllDemoApps(paused ? "pause" : "resume");
  return replies.some((r) => r.ok) ? paused : !paused;
}

export async function fastForwardDemoDay() {
  await requireDemo();
  await fastForwardDemo();
  refreshPages();
}

/** Empties the board and lets every AI app start its sample tasks again. */
export async function resetDemoBoard(): Promise<string> {
  await requireDemo();
  const replies = await resetDemo();
  refreshPages();
  const down = replies.filter((r) => !r.ok).map((r) => `${r.app} (${r.error})`);
  const mail = replies.some((r) => r.app === "MAIL" && r.ok);
  if (down.length) return `Board reset. Not reset: ${down.join(", ")}`;
  return mail ? "Board reset: the starting mails are arriving in the mailbox" : "Board reset: new mail in the mail router's Inbox will appear here";
}

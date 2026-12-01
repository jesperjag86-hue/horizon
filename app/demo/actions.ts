"use server";

import { AuthError } from "next-auth";
import { revalidatePath } from "next/cache";
import { auth, signIn } from "@/auth";
import { isDemoMode } from "@/lib/demoMode";
import {
  createDemoTask,
  demoTick,
  fastForwardDemo,
  isDemoPaused,
  resetDemo,
  setDemoPaused,
  storeDemoResult,
} from "@/lib/demoServer";

/** Every demo action needs demo mode and a logged-in user. */
async function requireDemo() {
  if (!isDemoMode()) throw new Error("Demo mode is off");
  const session = await auth();
  if (!session?.user) throw new Error("Not logged in");
}

function refreshPages() {
  revalidatePath("/");
  revalidatePath("/tasks/[id]", "page");
}

/** "Store" on a fake AI app's result page: completes the task in Horizon. */
export async function storeDemoTask(appName: string, externalId: string) {
  await requireDemo();
  const session = await auth();
  await storeDemoResult(appName, externalId, session!.user.id);
  refreshPages();
  revalidatePath("/demo/apps/[app]/[externalId]", "page");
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

/** Called every second by the board: the fake AI apps do their work. */
export async function tickDemo(): Promise<string[]> {
  await requireDemo();
  return demoTick();
}

export async function newDemoTask(): Promise<string> {
  await requireDemo();
  const message = await createDemoTask();
  refreshPages();
  return message;
}

/** Pauses or resumes the fake AI apps. Returns the new paused state. */
export async function togglePauseDemo(): Promise<boolean> {
  await requireDemo();
  setDemoPaused(!isDemoPaused());
  refreshPages();
  return isDemoPaused();
}

export async function fastForwardDemoDay() {
  await requireDemo();
  await fastForwardDemo();
  refreshPages();
}

export async function resetDemoBoard() {
  await requireDemo();
  await resetDemo();
  refreshPages();
}

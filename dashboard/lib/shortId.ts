/**
 * Short task ids, like "by6f": 4 characters anyone can read aloud, type and
 * search for. No look-alikes (0/o, 1/l/i), so 31^4 ≈ 920,000 possible ids.
 * Every task gets one when it is created, and keeps it as its card moves from
 * the Mailbox to Completed.
 */
import { db } from "./db";

export const SHORT_ID_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const SHORT_ID_LENGTH = 4;
const PATTERN = new RegExp(`^[${SHORT_ID_ALPHABET}]{${SHORT_ID_LENGTH}}$`);

export function randomShortId(random: () => number = Math.random): string {
  let id = "";
  for (let i = 0; i < SHORT_ID_LENGTH; i++) id += SHORT_ID_ALPHABET[Math.floor(random() * SHORT_ID_ALPHABET.length)];
  return id;
}

/** "#By6F " → "by6f" if it looks like a short id, else null. */
export function parseShortId(text: string): string | null {
  const id = text.trim().replace(/^#/, "").toLowerCase();
  return PATTERN.test(id) ? id : null;
}

/** A short id no task has yet. */
export async function newShortId(): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const id = randomShortId();
    if (!(await db.task.findUnique({ where: { shortId: id }, select: { id: true } }))) return id;
  }
  throw new Error("Could not find a free short id");
}

/** Gives every task that has none a short id (tasks from before short ids existed). */
export async function backfillShortIds(): Promise<number> {
  const missing = await db.task.findMany({ where: { shortId: null }, select: { id: true } });
  for (const t of missing) await db.task.update({ where: { id: t.id }, data: { shortId: await newShortId() } });
  return missing.length;
}

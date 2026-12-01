"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { generateApiKey, hashApiKey } from "@/lib/apiKey";

async function requireAdmin() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") throw new Error("Admin only");
  return session.user;
}

const newUserSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["ADMIN", "EMPLOYEE"]),
});

export type FormState = { error?: string; ok?: string; apiKey?: { app: string; key: string } };

export async function createUser(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = newUserSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const { password, ...data } = parsed.data;
  const exists = await db.user.findUnique({ where: { email: data.email } });
  if (exists) return { error: "A user with that email already exists" };
  await db.user.create({ data: { ...data, passwordHash: await bcrypt.hash(password, 10) } });
  revalidatePath("/admin");
  return { ok: `Created ${data.email}` };
}

export async function setUserActive(userId: string, active: boolean) {
  const me = await requireAdmin();
  if (userId === me.id) throw new Error("You cannot deactivate yourself");
  await db.user.update({ where: { id: userId }, data: { active } });
  revalidatePath("/admin");
}

export async function regenerateApiKey(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const appId = String(formData.get("appId"));
  const app = await db.aiApp.findUnique({ where: { id: appId } });
  if (!app) return { error: "Unknown app" };
  const key = generateApiKey(app.name);
  await db.aiApp.update({ where: { id: app.id }, data: { apiKeyHash: hashApiKey(key) } });
  return { apiKey: { app: app.name, key } };
}

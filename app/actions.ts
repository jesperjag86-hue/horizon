"use server";

import { AuthError } from "next-auth";
import { revalidatePath } from "next/cache";
import { auth, signIn, signOut } from "@/auth";
import { db } from "@/lib/db";

export async function login(_prev: string | undefined, formData: FormData) {
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirectTo: "/",
    });
  } catch (err) {
    if (err instanceof AuthError) return "Wrong email or password.";
    throw err; // the redirect after a successful login is thrown as an error
  }
}

export async function logout() {
  await signOut({ redirectTo: "/login" });
}

export async function completeTask(taskId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Not logged in");
  // Only READY tasks can be completed; updateMany avoids a race with the AI app.
  await db.task.updateMany({
    where: { id: taskId, status: "READY" },
    data: { status: "DONE", completedAt: new Date(), completedById: session.user.id },
  });
  revalidatePath("/");
  revalidatePath("/tasks/[id]", "page");
}

export async function reopenTask(taskId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Not logged in");
  await db.task.updateMany({
    where: { id: taskId, status: "DONE" },
    data: { status: "READY", completedAt: null, completedById: null },
  });
  revalidatePath("/");
  revalidatePath("/tasks/[id]", "page");
}

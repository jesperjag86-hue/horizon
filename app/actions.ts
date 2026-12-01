"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";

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

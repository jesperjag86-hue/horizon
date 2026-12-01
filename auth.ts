import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authConfig } from "./auth.config";
import { db } from "./lib/db";
import { isDemoMode } from "./lib/demoMode";
import { findDemoUser } from "./lib/demoData";
import { ensureDemoUser } from "./lib/demoServer";

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const sessionUser = (u: { id: string; email: string; name: string; role: string }) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    // Normal email + password login.
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const email = parsed.data.email.toLowerCase();
        // Demo mode: the demo accounts exist as soon as someone uses them.
        const demoUser = isDemoMode() ? findDemoUser(email) : null;
        if (demoUser) await ensureDemoUser(demoUser);

        const user = await db.user.findUnique({ where: { email } });
        if (!user || !user.active) return null;
        const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
        return ok ? sessionUser(user) : null;
      },
    }),
    // One-click "Log in as demo user". Only works when DEMO_MODE=true.
    Credentials({
      id: "demo",
      name: "Demo",
      credentials: { email: {} },
      async authorize(raw) {
        if (!isDemoMode()) return null;
        const demoUser = findDemoUser(String(raw?.email ?? ""));
        if (!demoUser) return null;
        const user = await ensureDemoUser(demoUser);
        return user.active ? sessionUser(user) : null;
      },
    }),
  ],
});

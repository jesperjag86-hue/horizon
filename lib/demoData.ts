/**
 * The demo accounts for demo mode (DEMO_MODE=true): the one-click logins on
 * Horizon's login page. The AI apps use the same accounts (APP_USERS).
 */

export const DEMO_PASSWORD = "demo";

export const DEMO_USERS = [
  { email: "anna@horizon.demo", name: "Anna Jensen", role: "EMPLOYEE" },
  { email: "peter@horizon.demo", name: "Peter Holm", role: "EMPLOYEE" },
  { email: "admin@horizon.demo", name: "Admin", role: "ADMIN" },
] as const;

export type DemoUser = (typeof DEMO_USERS)[number];

export function findDemoUser(email: string): DemoUser | null {
  const e = email.trim().toLowerCase();
  return DEMO_USERS.find((u) => u.email === e) ?? null;
}

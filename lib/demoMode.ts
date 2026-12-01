/**
 * Demo mode makes the real app behave like the stand-alone demo:
 * one-click demo logins, built-in fake AI apps and demo controls.
 * Turn it on with DEMO_MODE=true in .env. Never enable it in production:
 * anyone could log in without a password.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

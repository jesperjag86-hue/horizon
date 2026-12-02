/**
 * Demo mode: one-click demo logins and the demo controls (pause, new task,
 * reset, fast-forward), passed on to the AI apps, which then work with dummy
 * data. Turn it on with DEMO_MODE=true in docker/.env. Never enable it in
 * production: anyone could log in without a password.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

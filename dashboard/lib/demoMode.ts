/**
 * Demo mode (DEMO_MODE=true; in docker/.env: LOGIN_REQUIRED=false): one-click demo logins
 * without a password, and the demo controls for everyone. Never in production: anyone could
 * log in without a password.
 */
export function isDemoMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.DEMO_MODE === "true";
}

/**
 * The demo controls (Reset demo, Pause, New task now, Fast-forward), passed on to the AI apps:
 * on in demo mode, or with DEMO_CONTROLS=true while login is required.
 */
export function demoControlsOn(env: Record<string, string | undefined> = process.env): boolean {
  return isDemoMode(env) || env.DEMO_CONTROLS?.trim().toLowerCase() === "true";
}

/** Who may use them: everyone in demo mode; with login required, only admins (Reset deletes everything). */
export function mayUseDemoControls(role: string | undefined, env: Record<string, string | undefined> = process.env): boolean {
  return demoControlsOn(env) && (isDemoMode(env) || role === "ADMIN");
}

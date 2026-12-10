/**
 * Runs once when the server starts: with HORIZON_ENV=prod, settings meant for tests stop the
 * server (lib/production.ts). Next.js only logs an error thrown here and serves on, so the
 * process exits itself.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { refuseUnsafe } = await import("./lib/production");
  try {
    refuseUnsafe();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}

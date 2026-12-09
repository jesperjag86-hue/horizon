/**
 * Test data flag: TEST_DATA=true in docker/.env (the default) shows a banner on every
 * page saying that Horizon is not working on production data. The tasks then come from
 * test mails (for example the mailhandler project's sample mails) and the AI apps' own
 * test setups. Set TEST_DATA=false only on a Horizon that receives real mail.
 *
 * Separate from demo mode (lib/demoMode.ts), which is about logging in without a
 * password and the demo controls.
 */
export function isTestData(env: Record<string, string | undefined> = process.env): boolean {
  return env.TEST_DATA?.trim().toLowerCase() !== "false";
}

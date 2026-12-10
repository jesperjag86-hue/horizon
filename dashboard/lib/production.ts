/**
 * What production refuses: with HORIZON_ENV=prod, Horizon does not start (neither the
 * server nor its migrate step) when a setting is meant only for test data. The AI apps
 * and the mail handler refuse the same way (their production.py).
 *
 * HORIZON_ENV is local (the default), dev, test or prod. In prod:
 *   - demo mode must be off (DEMO_MODE; LOGIN_REQUIRED=false in docker/.env): anyone could
 *     log in without a password;
 *   - DEMO_CONTROLS must be off: Reset demo deletes every task and every app's data;
 *   - TEST_DATA must be false: the banner would say the real data is test data.
 */
import { isDemoMode } from "./demoMode";

export const ENVIRONMENTS = ["local", "dev", "test", "prod"] as const;
export type HorizonEnv = (typeof ENVIRONMENTS)[number];
type Env = Record<string, string | undefined>;

export function horizonEnv(env: Env = process.env): HorizonEnv {
  const value = (env.HORIZON_ENV ?? "").trim().toLowerCase() || "local";
  if (!(ENVIRONMENTS as readonly string[]).includes(value)) {
    throw new Error(`HORIZON_ENV must be one of ${ENVIRONMENTS.join(", ")}, got "${value}"`);
  }
  return value as HorizonEnv;
}

/** What is not allowed in production, as sentences (empty: all is well). */
export function productionProblems(env: Env = process.env): string[] {
  const found: string[] = [];
  if (isDemoMode(env)) found.push("demo mode is on (LOGIN_REQUIRED=false): anyone could log in without a password");
  if (env.DEMO_CONTROLS?.trim().toLowerCase() === "true") found.push("DEMO_CONTROLS is on: Reset demo deletes every task and every app's data");
  if (env.TEST_DATA?.trim().toLowerCase() !== "false") found.push("TEST_DATA is not false: the banner would call real data test data");
  return found;
}

/** Call when starting. Returns the environment; in prod, throws on any problem. */
export function refuseUnsafe(env: Env = process.env): HorizonEnv {
  const where = horizonEnv(env);
  const found = where === "prod" ? productionProblems(env) : [];
  if (found.length) throw new Error(`Refusing to start with HORIZON_ENV=prod:\n  - ${found.join("\n  - ")}`);
  return where;
}

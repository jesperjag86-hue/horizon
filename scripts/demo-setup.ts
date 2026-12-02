/**
 * One-time setup for running Horizon with the AI applications on this machine.
 *
 *   npm run demo:setup             # demo mode (sample PDFs, dummy reader)
 *   npm run demo:setup -- --real   # real mode (the apps read PDFs you drop in)
 *   npm run demo:setup -- --force  # also overwrite existing ai-applications/<app>/.env
 *
 * For each AI app (HIRO, HIPPO, HORSE) and the mail handler (MAIL) it:
 *   - creates a new API key in Horizon's database (like Admin -> Regenerate API key),
 *   - writes ai-applications/<app>/.env from its .env.example, with that key,
 *     a session secret, and the demo settings.
 * It also makes sure Horizon's .env has DEMO_MODE, DEMO_AI_APPS and DEMO_CONTROL_TOKEN.
 * The apps do not feed themselves sample PDFs (DEMO_NEW_TASK_SECONDS=0): the fake
 * mail handler (ai-applications/mailhandler, started by demo:start) delivers them.
 *
 * An app whose .env already exists is left alone (its key is not changed),
 * unless --force is given.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { generateApiKey, hashApiKey } from "../lib/apiKey";
import { TASK_APPS } from "../lib/constants";

const db = new PrismaClient();
const args = process.argv.slice(2);
const force = args.includes("--force");
const demo = !args.includes("--real");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const appsDir = process.env.AI_APPS_DIR ?? path.join(root, "ai-applications");
const horizonEnv = process.env.HORIZON_ENV_FILE ?? path.join(root, ".env");

const PORTS: Record<string, number> = { HIRO: 8001, HIPPO: 8002, HORSE: 8003, MAIL: 8004 };
/** Folder in ai-applications/ for each sender of tasks. */
const FOLDERS: Record<string, string> = { HIRO: "hiro", HIPPO: "hippo", HORSE: "horse", MAIL: "mailhandler" };

/** Sets KEY=value in an env file's text: replaces the line if present, else appends it. */
export function setEnv(text: string, key: string, value: string): string {
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, "m");
  return re.test(text) ? text.replace(re, line) : `${text.replace(/\n*$/, "\n")}${line}\n`;
}

function getEnv(text: string, key: string): string | undefined {
  return text.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim() || undefined;
}

async function main() {
  // --- Horizon's .env ---
  let horizon = existsSync(horizonEnv) ? readFileSync(horizonEnv, "utf8") : "";
  const token = getEnv(horizon, "DEMO_CONTROL_TOKEN") ?? randomBytes(24).toString("hex");
  horizon = setEnv(horizon, "DEMO_MODE", demo ? "true" : "false");
  horizon = setEnv(
    horizon,
    "DEMO_AI_APPS",
    TASK_APPS.map((a) => `${a}=http://localhost:${PORTS[a]}`).join(","),
  );
  horizon = setEnv(horizon, "DEMO_CONTROL_TOKEN", token);
  writeFileSync(horizonEnv, horizon);
  console.log(`Horizon .env: DEMO_MODE=${demo}, DEMO_AI_APPS and DEMO_CONTROL_TOKEN set`);

  // --- each AI app ---
  for (const name of TASK_APPS) {
    const dir = path.join(appsDir, FOLDERS[name]);
    const envFile = path.join(dir, ".env");
    if (existsSync(envFile) && !force) {
      let text = readFileSync(envFile, "utf8");
      text = setEnv(text, "DEMO_MODE", demo ? "true" : "false");
      text = setEnv(text, "DEMO_CONTROL_TOKEN", token);
      if (name !== "MAIL") text = setEnv(text, "DEMO_NEW_TASK_SECONDS", "0");
      writeFileSync(envFile, text);
      console.log(`${name}: .env exists - kept its API key, set DEMO_MODE=${demo} and the demo token`);
      continue;
    }
    const key = generateApiKey(name);
    await db.aiApp.upsert({
      where: { name },
      update: { apiKeyHash: hashApiKey(key) },
      create: { name, apiKeyHash: hashApiKey(key) },
    });
    let text = readFileSync(path.join(dir, ".env.example"), "utf8");
    text = setEnv(text, "HORIZON_API_KEY", key);
    text = setEnv(text, "SESSION_SECRET", randomBytes(32).toString("base64url"));
    text = setEnv(text, "DEMO_MODE", demo ? "true" : "false");
    text = setEnv(text, "DEMO_CONTROL_TOKEN", token);
    // The fake mail handler delivers the documents, so the app does not feed itself.
    if (name !== "MAIL") text = setEnv(text, "DEMO_NEW_TASK_SECONDS", "0");
    writeFileSync(envFile, text);
    console.log(`${name}: new API key created in Horizon, ${path.relative(root, envFile)} written`);
  }

  console.log(`\nDone. Start everything with: npm run demo:start`);
  if (demo) console.log("Then log in with one click and press 'Reset demo' on the board.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

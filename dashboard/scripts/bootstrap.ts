/**
 * Prepares Horizon's database when the container starts (see Dockerfile and
 * scripts/migrate.sh). Safe to run on every start:
 *   - creates the admin user (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD) if missing
 *   - creates the demo accounts if DEMO_MODE=true
 *   - registers the API key of every app whose <APP>_API_KEY is set
 *     (HIRO_API_KEY, HIPPO_API_KEY, HORSE_API_KEY, MAIL_API_KEY), so the
 *     containers can talk to Horizon without anyone opening the Admin page
 *   - refuses settings meant for tests when HORIZON_ENV=prod (lib/production.ts)
 *   - gives older tasks a short id ("by6f") if they have none
 */
import bcrypt from "bcryptjs";
import { db } from "../lib/db";
import { hashApiKey } from "../lib/apiKey";
import { TASK_APPS } from "../lib/constants";
import { ensureDemoUsers } from "../lib/demoServer";
import { refuseUnsafe } from "../lib/production";
import { backfillShortIds } from "../lib/shortId";

async function main() {
  refuseUnsafe(); // HORIZON_ENV=prod: settings meant for tests stop the migrate step, and so the stack
  if (process.argv.includes("--check")) return; // migrate.sh: only the check, before any migration
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@horizon.local").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (password && !(await db.user.findUnique({ where: { email } }))) {
    await db.user.create({ data: { email, name: "Admin", role: "ADMIN", passwordHash: await bcrypt.hash(password, 10) } });
    console.log(`bootstrap: admin user ${email} created`);
  }
  if (process.env.DEMO_MODE === "true") {
    await ensureDemoUsers();
    console.log("bootstrap: demo accounts ready");
  }
  for (const name of TASK_APPS) {
    const key = process.env[`${name}_API_KEY`];
    if (!key) continue;
    const apiKeyHash = hashApiKey(key);
    await db.aiApp.upsert({ where: { name }, update: { apiKeyHash }, create: { name, apiKeyHash } });
    console.log(`bootstrap: API key for ${name} registered`);
  }
  const ids = await backfillShortIds();
  if (ids) console.log(`bootstrap: short ids given to ${ids} older tasks`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

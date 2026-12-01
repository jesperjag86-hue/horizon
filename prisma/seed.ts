/**
 * Seeds the first admin user and the three AI apps.
 * Prints a fresh API key for every app that does not have one yet.
 *
 *   npm run db:seed              # admin + apps
 *   npm run db:seed -- --demo    # also replace all tasks with the demo board + demo accounts
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { generateApiKey, hashApiKey } from "../lib/apiKey";
import { AI_APPS } from "../lib/constants";
import { DEMO_PASSWORD, DEMO_USERS } from "../lib/demoData";
import { resetDemo } from "../lib/demoServer";

const db = new PrismaClient();

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@horizon.local").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error("Set SEED_ADMIN_PASSWORD in .env");

  const admin = await db.user.upsert({
    where: { email },
    update: {},
    create: { email, name: "Admin", role: "ADMIN", passwordHash: await bcrypt.hash(password, 10) },
  });
  console.log(`Admin user: ${admin.email}`);

  const newKeys: Record<string, string> = {};
  for (const name of AI_APPS) {
    const existing = await db.aiApp.findUnique({ where: { name } });
    if (existing) continue;
    const key = generateApiKey(name);
    await db.aiApp.create({ data: { name, apiKeyHash: hashApiKey(key) } });
    newKeys[name] = key;
  }
  if (Object.keys(newKeys).length) {
    console.log("\nNew API keys (store them now, they are not shown again):");
    for (const [name, key] of Object.entries(newKeys)) console.log(`  ${name}=${key}`);
  } else {
    console.log("AI apps already exist. Regenerate keys from /admin if needed.");
  }

  if (process.argv.includes("--demo")) {
    // Same starting board as the stand-alone demo (lib/demoData.ts).
    // Note: this replaces ALL existing tasks.
    await resetDemo();
    console.log("Replaced all tasks with the demo starting board, and created the demo accounts:");
    for (const u of DEMO_USERS) console.log(`  ${u.email} (password: ${DEMO_PASSWORD})`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

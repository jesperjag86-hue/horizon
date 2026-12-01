/**
 * Seeds the first admin user and the three AI apps.
 * Prints a fresh API key for every app that does not have one yet.
 *
 *   npm run db:seed              # admin + apps
 *   npm run db:seed -- --demo    # also add demo tasks (incl. one overdue)
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { generateApiKey, hashApiKey } from "../lib/apiKey";
import { AI_APPS } from "../lib/constants";

const db = new PrismaClient();
const DAY = 24 * 60 * 60 * 1000;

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
    const apps = await db.aiApp.findMany();
    const byName = Object.fromEntries(apps.map((a) => [a.name, a.id]));
    const now = Date.now();
    const demo = [
      { app: "HIRO", externalId: "demo-1", title: "Candidate screening: Backend Developer", status: "READY", readyAt: new Date(now - 4 * DAY) },
      { app: "HIPPO", externalId: "demo-2", title: "Invoice batch reconciliation", status: "READY", readyAt: new Date(now - 2 * 3600_000) },
      { app: "HORSE", externalId: "demo-3", title: "Weekly logistics forecast", status: "RUNNING", readyAt: null },
      { app: "HIRO", externalId: "demo-4", title: "Interview summary: Sales Lead", status: "RUNNING", readyAt: null },
      { app: "HORSE", externalId: "demo-5", title: "Route optimisation report", status: "READY", readyAt: new Date(now - 1 * DAY) },
    ];
    for (const t of demo) {
      const appId = byName[t.app];
      await db.task.upsert({
        where: { appId_externalId: { appId, externalId: t.externalId } },
        update: { status: t.status, readyAt: t.readyAt, completedAt: null, completedById: null },
        create: {
          appId,
          externalId: t.externalId,
          title: t.title,
          description: `Demo task produced by ${t.app}.`,
          status: t.status,
          readyAt: t.readyAt,
          createdAt: new Date((t.readyAt?.getTime() ?? now) - 3600_000),
        },
      });
    }
    console.log(`Added ${demo.length} demo tasks.`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

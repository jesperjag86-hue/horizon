// make migration name=add_x: writes prisma/migrations/<timestamp>_<name>/migration.sql with
// the SQL that takes the database from the existing migrations to prisma/schema.prisma.
// Works without an interactive terminal (unlike `prisma migrate dev`).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const name = (process.argv[2] ?? "").replace(/[^a-z0-9_]/gi, "_");
if (!name) {
  console.error("Give it a name: make migration name=add_priority");
  process.exit(1);
}
const sql = execFileSync("node_modules/.bin/prisma", [
  "migrate", "diff",
  "--from-migrations", "prisma/migrations",
  "--to-schema-datamodel", "prisma/schema.prisma",
  "--shadow-database-url", "file:/tmp/shadow.db",
  "--script",
]).toString();
if (/empty migration/i.test(sql)) {
  console.log("No changes in schema.prisma: nothing to migrate.");
  process.exit(0);
}
const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const dir = `prisma/migrations/${stamp}_${name}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/migration.sql`, sql);
console.log(`Created ${dir}/migration.sql`);

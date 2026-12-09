import { execSync } from "node:child_process";
import { testDatabaseUrl } from "./testDatabase";

// Empties the throwaway schema "horizon_test" and creates Horizon's tables in it, for every
// test run (never touches the schema "horizon", Horizon's own data). The tables are dropped one
// by one: Horizon's login owns the schema but may not create schemas, so the schema itself stays.
const EMPTY_TEST_SCHEMA = `DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'horizon_test' LOOP
    EXECUTE format('DROP TABLE horizon_test.%I CASCADE', t.tablename);
  END LOOP;
END $$;`;

export default function setup() {
  const env = { ...process.env, DATABASE_URL: testDatabaseUrl() };
  execSync(`npx prisma db execute --stdin --url "${env.DATABASE_URL}"`, { env, input: EMPTY_TEST_SCHEMA, stdio: ["pipe", "ignore", "inherit"] });
  execSync("npx prisma db push --skip-generate --accept-data-loss", { env, stdio: ["ignore", "ignore", "inherit"] });
}

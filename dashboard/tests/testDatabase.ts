/**
 * The tests' database: the same PostgreSQL database as Horizon, in a throwaway schema
 * "horizon_test" (owned by Horizon's login; see deploy/docker/postgres/init.sh), emptied at the
 * start of every test run. Horizon's own data (schema "horizon") is never touched.
 */
export function withSchema(url: string, schema: string): string {
  const u = new URL(url);
  u.searchParams.set("schema", schema);
  return u.toString();
}

export function testDatabaseUrl(env: Record<string, string | undefined> = process.env): string {
  const base = env.DATABASE_URL;
  if (!base?.startsWith("postgres")) {
    throw new Error("DATABASE_URL must point at Horizon's PostgreSQL database: run the tests with make test-horizon");
  }
  return withSchema(base, "horizon_test");
}

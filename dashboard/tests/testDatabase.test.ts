import { describe, expect, it } from "vitest";
import { testDatabaseUrl, withSchema } from "./testDatabase";

describe("the tests' database", () => {
  it("is Horizon's database with the schema horizon_test, never horizon", () => {
    expect(testDatabaseUrl({ DATABASE_URL: "postgresql://horizon:pw@postgres:5432/horizon?schema=horizon" }))
      .toBe("postgresql://horizon:pw@postgres:5432/horizon?schema=horizon_test");
    expect(withSchema("postgresql://h@db/horizon", "x")).toBe("postgresql://h@db/horizon?schema=x");
  });

  it("refuses anything that is not PostgreSQL", () => {
    expect(() => testDatabaseUrl({ DATABASE_URL: "file:./test.db" })).toThrow("make test-horizon");
  });
});

import { describe, expect, it } from "vitest";
import { DEMO_USERS, findDemoUser } from "@/lib/demoData";

describe("demo accounts", () => {
  it("finds users case-insensitively", () => {
    expect(findDemoUser(" Anna@Horizon.demo ")?.name).toBe("Anna Jensen");
    expect(findDemoUser("someone@else.com")).toBeNull();
  });
  it("has exactly one admin", () => {
    expect(DEMO_USERS.filter((u) => u.role === "ADMIN").map((u) => u.email)).toEqual(["admin@horizon.demo"]);
  });
});

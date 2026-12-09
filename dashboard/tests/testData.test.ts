import { describe, expect, it } from "vitest";
import { isTestData } from "@/lib/testData";

describe("test data flag", () => {
  it("is on unless TEST_DATA is false: a Horizon is never shown as production by accident", () => {
    expect(isTestData({})).toBe(true);
    expect(isTestData({ TEST_DATA: "true" })).toBe(true);
    expect(isTestData({ TEST_DATA: "" })).toBe(true);
    expect(isTestData({ TEST_DATA: "false" })).toBe(false);
    expect(isTestData({ TEST_DATA: " FALSE " })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { horizonEnv, productionProblems, refuseUnsafe } from "@/lib/production";

const safe = { HORIZON_ENV: "prod", DEMO_MODE: "false", DEMO_CONTROLS: "false", TEST_DATA: "false" };

describe("HORIZON_ENV=prod refuses settings meant for tests", () => {
  it("defaults to local and allows anything outside prod", () => {
    expect(horizonEnv({})).toBe("local");
    expect(refuseUnsafe({ HORIZON_ENV: "test", DEMO_MODE: "true", DEMO_CONTROLS: "true" })).toBe("test");
  });

  it("refuses an unknown environment", () => {
    expect(() => refuseUnsafe({ HORIZON_ENV: "production" })).toThrow(/must be one of/);
  });

  it("refuses demo mode, the demo controls and the test data banner in prod", () => {
    expect(productionProblems({ HORIZON_ENV: "prod" })).toHaveLength(1); // TEST_DATA defaults to on
    expect(() => refuseUnsafe({ ...safe, DEMO_MODE: "true" })).toThrow(/demo mode/);
    expect(() => refuseUnsafe({ ...safe, DEMO_CONTROLS: "true" })).toThrow(/DEMO_CONTROLS/);
    expect(() => refuseUnsafe({ ...safe, TEST_DATA: "true" })).toThrow(/TEST_DATA/);
  });

  it("starts with safe settings", () => {
    expect(refuseUnsafe(safe)).toBe("prod");
  });
});

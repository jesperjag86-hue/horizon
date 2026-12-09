import { describe, expect, it } from "vitest";
import { demoControlsOn, isDemoMode, mayUseDemoControls } from "@/lib/demoMode";

describe("demo mode and the demo controls", () => {
  it("login required with DEMO_CONTROLS: only admins get the controls, nobody gets one-click logins", () => {
    const env = { DEMO_MODE: "false", DEMO_CONTROLS: "true" };
    expect(isDemoMode(env)).toBe(false);
    expect(demoControlsOn(env)).toBe(true);
    expect(mayUseDemoControls("ADMIN", env)).toBe(true);
    expect(mayUseDemoControls("EMPLOYEE", env)).toBe(false);
  });

  it("demo mode: everyone gets the controls", () => {
    expect(mayUseDemoControls("EMPLOYEE", { DEMO_MODE: "true" })).toBe(true);
  });

  it("neither: nobody", () => {
    expect(demoControlsOn({})).toBe(false);
    expect(mayUseDemoControls("ADMIN", { DEMO_MODE: "false", DEMO_CONTROLS: "false" })).toBe(false);
  });
});

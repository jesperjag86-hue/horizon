import { describe, expect, it } from "vitest";
import { OVERDUE_MS, taskColor } from "@/lib/taskColor";

const now = new Date("2026-12-01T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("taskColor", () => {
  it("running tasks are orange, even when old", () => {
    expect(taskColor({ status: "RUNNING", readyAt: null }, now)).toBe("orange");
  });

  it("ready tasks are green", () => {
    expect(taskColor({ status: "READY", readyAt: ago(60_000) }, now)).toBe("green");
  });

  it("ready for exactly 3 days is still green", () => {
    expect(taskColor({ status: "READY", readyAt: ago(OVERDUE_MS) }, now)).toBe("green");
  });

  it("ready for more than 3 days is red", () => {
    expect(taskColor({ status: "READY", readyAt: ago(OVERDUE_MS + 1) }, now)).toBe("red");
  });

  it("accepts ISO strings", () => {
    expect(taskColor({ status: "READY", readyAt: ago(4 * 86_400_000).toISOString() }, now)).toBe("red");
  });

  it("completed tasks are grey", () => {
    expect(taskColor({ status: "DONE", readyAt: ago(10 * 86_400_000) }, now)).toBe("grey");
  });
});

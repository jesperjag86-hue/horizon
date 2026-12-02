import { describe, expect, it } from "vitest";
import { OVERDUE_MS, taskStage } from "@/lib/stage";

const now = new Date("2026-12-01T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("taskStage", () => {
  it("follows the pipeline", () => {
    const stage = (status: string) => taskStage({ status, readyAt: null }, now);
    expect(["RECEIVED", "PROCESSING", "STAGED", "RUNNING", "FAILED", "DONE"].map(stage)).toEqual([
      "mailbox",
      "processing",
      "staging",
      "running",
      "failure",
      "done",
    ]);
  });

  it("ready tasks are ready", () => {
    expect(taskStage({ status: "READY", readyAt: ago(60_000) }, now)).toBe("ready");
  });

  it("ready for exactly 3 days is still ready", () => {
    expect(taskStage({ status: "READY", readyAt: ago(OVERDUE_MS) }, now)).toBe("ready");
  });

  it("ready for more than 3 days is overdue", () => {
    expect(taskStage({ status: "READY", readyAt: ago(OVERDUE_MS + 1) }, now)).toBe("overdue");
  });

  it("accepts ISO strings", () => {
    expect(taskStage({ status: "READY", readyAt: ago(4 * 86_400_000).toISOString() }, now)).toBe("overdue");
  });

  it("failed and running tasks never become overdue", () => {
    expect(taskStage({ status: "FAILED", readyAt: ago(10 * 86_400_000) }, now)).toBe("failure");
    expect(taskStage({ status: "RUNNING", readyAt: null }, now)).toBe("running");
  });
});

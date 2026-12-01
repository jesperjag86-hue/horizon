import { describe, expect, it } from "vitest";
import { groupIntoColumns } from "@/lib/board";
import {
  DEMO_JOBS,
  DEMO_RUN_MS,
  DEMO_USERS,
  demoProgress,
  demoRunMs,
  findDemoUser,
  initialDemoTasks,
  randomDemoJob,
} from "@/lib/demoData";

describe("demo accounts", () => {
  it("finds users case-insensitively", () => {
    expect(findDemoUser(" Anna@Horizon.demo ")?.name).toBe("Anna Jensen");
    expect(findDemoUser("someone@else.com")).toBeNull();
  });
  it("has exactly one admin", () => {
    expect(DEMO_USERS.filter((u) => u.role === "ADMIN").map((u) => u.email)).toEqual(["admin@horizon.demo"]);
  });
});

describe("fake jobs", () => {
  it("random jobs come from the app's own list", () => {
    for (let i = 0; i < 50; i++) {
      const job = randomDemoJob();
      expect(DEMO_JOBS[job.app].map(([t]) => t)).toContain(job.title);
    }
    expect(randomDemoJob("HORSE").app).toBe("HORSE");
  });

  it("run time is stable per id and within range", () => {
    expect(demoRunMs("abc")).toBe(demoRunMs("abc"));
    for (const id of ["a", "b", "task-123", "cmabc0001xyz"]) {
      const ms = demoRunMs(id);
      expect(ms).toBeGreaterThanOrEqual(DEMO_RUN_MS.min);
      expect(ms).toBeLessThan(DEMO_RUN_MS.max);
    }
  });

  it("progress is clamped to 0–100", () => {
    expect(demoProgress(1000, 10_000, 6000)).toBe(50);
    expect(demoProgress(1000, 10_000, 99_000)).toBe(100);
    expect(demoProgress(1000, 10_000, 0)).toBe(0);
  });
});

describe("starting board", () => {
  it("has one overdue, two ready, two running and one completed task", () => {
    const now = Date.now();
    const g = groupIntoColumns(initialDemoTasks(now), now);
    expect([g.red.length, g.green.length, g.orange.length, g.grey.length]).toEqual([1, 2, 2, 1]);
    expect(g.grey[0].completedBy).toBe("Peter Holm");
  });
});

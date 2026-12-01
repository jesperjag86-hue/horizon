import { describe, expect, it } from "vitest";
import { groupIntoColumns } from "@/lib/board";
import { visibleResult } from "@/lib/board";
import {
  DEMO_JOBS,
  demoResultFor,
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
      expect(DEMO_JOBS[job.app].map((j) => j.title)).toContain(job.title);
    }
    expect(randomDemoJob("HORSE").app).toBe("HORSE");
  });

  it("does not pick a file that is already open on the board", () => {
    const allButOne = new Set(Object.values(DEMO_JOBS).flat().map((j) => j.title));
    const free = DEMO_JOBS.HIPPO[2].title;
    allButOne.delete(free);
    for (let i = 0; i < 30; i++) expect(randomDemoJob(undefined, Math.random, allButOne).title).toBe(free);
    // A file that is only completed is preferred over one that is still open.
    const seen = new Set(Object.values(DEMO_JOBS).flat().map((j) => j.title));
    for (let i = 0; i < 30; i++) expect(randomDemoJob(undefined, Math.random, allButOne, seen).title).toBe(free);
    // A file not on the board at all is preferred over a completed one.
    const seenButOne = new Set(seen);
    const unseen = DEMO_JOBS.HIRO[3].title;
    seenButOne.delete(unseen);
    for (let i = 0; i < 30; i++) expect(randomDemoJob(undefined, Math.random, new Set(), seenButOne).title).toBe(unseen);
    // If every file is busy it still returns a job.
    const all = new Set(Object.values(DEMO_JOBS).flat().map((j) => j.title));
    expect(randomDemoJob(undefined, Math.random, all).title).toBeTruthy();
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

describe("results", () => {
  it("every job has a task and a result, and titles do not give the result away", () => {
    for (const jobs of Object.values(DEMO_JOBS)) {
      for (const j of jobs) {
        expect(j.task.length).toBeGreaterThan(0);
        expect(j.result.length).toBeGreaterThan(0);
        expect(j.title).not.toMatch(/unclear|read:|changes/i);
        // The AI apps always read PDF files (HORSE: "old.pdf vs new.pdf").
        for (const file of j.title.split(" vs ")) expect(file).toMatch(/^[\w-]+\.pdf$/);
      }
    }
  });

  it("finds the result a fake app reports when it finishes", () => {
    const j = DEMO_JOBS.HORSE[1];
    expect(demoResultFor("HORSE", j.title)).toBe(j.result);
    expect(demoResultFor("HORSE", "no such job")).toBeNull();
  });

  it("running starting tasks have no result yet; the others do", () => {
    for (const t of initialDemoTasks()) {
      if (t.status === "RUNNING") expect(t.result).toBeNull();
      else expect(t.result).toBeTruthy();
    }
  });

  it("a result is never shown while the task is running", () => {
    expect(visibleResult({ status: "RUNNING", result: "secret" })).toBeNull();
    expect(visibleResult({ status: "READY", result: "Found it" })).toBe("Found it");
    expect(visibleResult({ status: "DONE", result: "  " })).toBeNull();
    expect(visibleResult({ status: "READY" })).toBeNull();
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

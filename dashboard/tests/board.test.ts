import { describe, expect, it } from "vitest";
import {
  BOARD_COLUMNS,
  DETAIL_TEXT,
  STAGES,
  ageText,
  groupByStage,
  cardSummary,
  mailSender,
  openInAppLabel,
  openTarget,
  taskFacts,
  timeAgo,
  toMs,
} from "@/lib/board";
import { visibleResult } from "@/lib/board";

const NOW = new Date("2026-12-01T12:00:00Z").getTime();
const S = 1000, MIN = 60 * S, H = 60 * MIN, DAY = 24 * H;

describe("timeAgo", () => {
  it.each([
    [5 * S, "just now"],
    [42 * S, "42 s ago"],
    [5 * MIN, "5 min ago"],
    [3 * H, "3 h ago"],
    [1 * DAY, "1 day ago"],
    [4 * DAY + 2 * H, "4 days ago"],
  ])("%i ms → %s", (diff, text) => {
    expect(timeAgo(NOW - diff, NOW)).toBe(text);
  });

  it("accepts Date, number and ISO string alike", () => {
    const t = NOW - 5 * MIN;
    expect(timeAgo(new Date(t), new Date(NOW))).toBe("5 min ago");
    expect(timeAgo(new Date(t).toISOString(), NOW)).toBe("5 min ago");
    expect(toMs(new Date(t))).toBe(t);
  });
});

describe("ageText", () => {
  const base = { createdAt: NOW - 2 * H, statusAt: NOW - 12 * S, readyAt: null, completedAt: null };
  it("shows how long a task has been in its stage", () => {
    expect(ageText({ ...base, status: "RECEIVED" }, NOW)).toBe("In the mailbox for 12 s");
    expect(ageText({ ...base, status: "PROCESSING" }, NOW)).toBe("Processing for 12 s");
    expect(ageText({ ...base, status: "STAGED" }, NOW)).toBe("Queued for 12 s");
    expect(ageText({ ...base, status: "RUNNING" }, NOW)).toBe("Reading for 12 s");
    expect(ageText({ ...base, status: "FAILED", statusAt: NOW - 5 * MIN }, NOW)).toBe("Failed 5 min ago");
  });
  it("ready", () => expect(ageText({ ...base, status: "READY", readyAt: NOW - H }, NOW)).toBe("Ready 1 h ago"));
  it("overdue", () => expect(ageText({ ...base, status: "READY", readyAt: NOW - 4 * DAY }, NOW)).toBe("Waiting for 4 days"));
  it("completed with name", () =>
    expect(ageText({ ...base, status: "DONE", readyAt: NOW - H, completedAt: NOW - 5 * MIN, completedBy: "Anna" }, NOW))
      .toBe("Completed 5 min ago by Anna"));
});

describe("cardSummary", () => {
  it("shows nothing under the file name while the work is under way", () => {
    for (const status of ["RECEIVED", "PROCESSING", "STAGED", "RUNNING"]) {
      expect(cardSummary({ status, result: "x", description: "Read the invoice." })).toBeNull();
    }
  });
  it("shows the result once done, or the description if there is no result", () => {
    expect(cardSummary({ status: "READY", result: "All good", description: "d" })).toEqual({ kind: "result", text: "All good" });
    expect(cardSummary({ status: "DONE", result: null, description: "d" })).toEqual({ kind: "description", text: "d" });
    expect(cardSummary({ status: "READY" })).toBeNull();
  });
});

describe("openTarget", () => {
  it("a task with a result opens the AI app; a running one opens Horizon's task page", () => {
    const url = "https://hiro.example/results/1";
    expect(openTarget({ status: "READY", resultUrl: url }, "/tasks/1")).toEqual({ href: url, inApp: true });
    expect(openTarget({ status: "DONE", resultUrl: url }, "/tasks/1")).toEqual({ href: url, inApp: true });
    expect(openTarget({ status: "RUNNING", resultUrl: url }, "/tasks/1")).toEqual({ href: "/tasks/1", inApp: false });
    expect(openTarget({ status: "STAGED", resultUrl: url }, "/tasks/1").inApp).toBe(false);
    // A mail opens the mail handler's page from the moment it arrives.
    expect(openTarget({ status: "RECEIVED", resultUrl: "http://mail/m/1" }, "/tasks/1")).toEqual({ href: "http://mail/m/1", inApp: true });
    expect(openTarget({ status: "READY", resultUrl: null }, "/tasks/1")).toEqual({ href: "/tasks/1", inApp: false });
  });

  it("in demo mode, the link tells the AI app who is clicking", () => {
    const t = openTarget({ status: "READY", resultUrl: "http://hiro.test/results/1" }, "/tasks/1", "anna@horizon.demo");
    expect(t.href).toBe("http://hiro.test/results/1?demo_user=anna%40horizon.demo");
    // Running tasks still open Horizon's own page.
    expect(openTarget({ status: "RUNNING", resultUrl: "http://x/r" }, "/tasks/1", "a@b").href).toBe("/tasks/1");
  });

    it("labels the button by status", () => {
    expect(openInAppLabel("HIRO", "READY")).toBe("Open in HIRO");
    expect(openInAppLabel("HIRO", "DONE")).toBe("View in HIRO");
    // The mail handler's mails
    expect(openInAppLabel("MAIL", "FAILED")).toBe("Open mail");
    expect(openInAppLabel("MAIL", "PROCESSING")).toBe("View mail");
    expect(openInAppLabel("MAIL", "DONE")).toBe("View mail");
  });

  it("reads the sender from a mail's description", () => {
    expect(mailSender("Mail from Nordlys Office <billing@nordlys.test>. Attachments: a.pdf.")).toBe("Nordlys Office");
    expect(mailSender("Read the invoice.")).toBeNull();
  });
});

describe("groupByStage", () => {
  const t = (id: string, status: string, readyAgo: number | null, extra: object = {}) => ({
    id, status, createdAt: NOW - 5 * DAY, statusAt: NOW - 5 * DAY, readyAt: readyAgo === null ? null : NOW - readyAgo, completedAt: null, ...extra,
  });

  it("puts tasks in the right column and sorts them", () => {
    const g = groupByStage([
      t("mail", "RECEIVED", null),
      t("routing", "PROCESSING", null),
      t("queued", "STAGED", null),
      t("ready-new", "READY", 1 * H),
      t("ready-old", "READY", 2 * DAY),
      t("overdue", "READY", 4 * DAY),
      t("run-new", "RUNNING", null, { statusAt: NOW - MIN }),
      t("run-old", "RUNNING", null, { statusAt: NOW - H }),
      t("failed", "FAILED", null),
      t("done-old", "DONE", 5 * DAY, { completedAt: NOW - 2 * DAY }),
      t("done-new", "DONE", 5 * DAY, { completedAt: NOW - H }),
    ], NOW);
    const ids = (stage: keyof typeof g) => g[stage].map((x) => x.id);
    expect([ids("mailbox"), ids("processing"), ids("staging"), ids("failure"), ids("overdue")]).toEqual([
      ["mail"], ["routing"], ["queued"], ["failed"], ["overdue"],
    ]);
    expect(ids("ready")).toEqual(["ready-old", "ready-new"]); // longest waiting first
    expect(ids("running")).toEqual(["run-old", "run-new"]);
    expect(ids("done")).toEqual(["done-new", "done-old"]); // newest completed first
  });

  it("has the pipeline columns, then the ones that need a person", () => {
    expect(BOARD_COLUMNS.map((c) => STAGES[c].title)).toEqual([
      "Mailbox", "Processing", "Staging", "Running", "Ready", "Failure", "Overdue",
    ]);
  });
});

describe("detail page texts", () => {
  it("lists the facts of a task", () => {
    const facts = taskFacts({ app: "HIRO", status: "RUNNING", createdAt: NOW - MIN, readyAt: null, completedAt: null }, NOW);
    expect(facts.map((f) => f.label)).toEqual(["AI application", "Status", "Received", "Ready", "Completed"]);
    expect(facts[1].value).toBe("Running");
    expect(facts[2].value).toMatch(/\(1 min ago\)$/);
    expect(facts[3].value).toBe("Not yet");
  });

  it("result placeholder depends on whether the task is running", () => {
    expect(DETAIL_TEXT.result("HIPPO", true)).toContain("when HIPPO has finished");
    expect(DETAIL_TEXT.result("HIPPO", false)).toBe("HIPPO did not send a result for this task.");
  });
});

describe("results", () => {
  it("a result is never shown while the work is under way", () => {
    expect(visibleResult({ status: "RUNNING", result: "secret" })).toBeNull();
    expect(visibleResult({ status: "STAGED", result: "secret" })).toBeNull();
    expect(visibleResult({ status: "FAILED", result: "Needs routing" })).toBe("Needs routing");
    expect(visibleResult({ status: "READY", result: "Found it" })).toBe("Found it");
    expect(visibleResult({ status: "DONE", result: "  " })).toBeNull();
    expect(visibleResult({ status: "READY" })).toBeNull();
  });
});

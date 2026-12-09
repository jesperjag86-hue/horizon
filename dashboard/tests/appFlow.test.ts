import { describe, expect, it, vi } from "vitest";
import { fetchAppFlow, flowSummary, horizonEvents, mergeFlow } from "@/lib/appFlow";

const RAW = "HIRO=http://hiro-runs:8001,HORSE=http://horse-runs:8003";
const APP_EVENTS = [
  { at: "2026-12-09T08:00:01.000+00:00", kind: "received", title: "HORSE received it from the mail handler" },
  { at: "2026-12-09T08:00:02.000+00:00", kind: "llm", title: "compare: LLM call to groq (openai/gpt-oss-120b)", seconds: 3.2,
    llm: { provider: "groq", model: "openai/gpt-oss-120b", input_tokens: 2500, output_tokens: 300 } },
  { at: "2026-12-09T08:00:06.000+00:00", kind: "llm", title: "check: LLM call to groq (openai/gpt-oss-20b) failed",
    llm: { provider: "groq", model: "openai/gpt-oss-20b", input_tokens: 0, output_tokens: 0 } },
];

describe("the flow", () => {
  it("asks the task's app for its run's flow, at its address in AI_APPS", async () => {
    const fetchFn = vi.fn(async () => Response.json({ events: APP_EVENTS }));
    const reply = await fetchAppFlow("HORSE", "horse-2026/1", { raw: RAW, fetchFn: fetchFn as unknown as typeof fetch });
    expect((fetchFn.mock.calls[0] as unknown[])[0]).toBe("http://horse-runs:8003/api/runs/horse-2026%2F1/flow");
    expect(reply.error).toBeNull();
    expect(reply.events.map((e) => e.source)).toEqual(["HORSE", "HORSE", "HORSE"]);
  });

  it("never fails: an unknown, old or unreachable app gives a reason instead", async () => {
    expect((await fetchAppFlow("HARE", "x", { raw: RAW })).error).toMatch("not in AI_APPS");
    const old = vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    expect((await fetchAppFlow("HIRO", "x", { raw: RAW, fetchFn: old })).error).toMatch("no flow for this task");
    const down = vi.fn(async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    expect((await fetchAppFlow("HIRO", "x", { raw: RAW, fetchFn: down })).error).toBe("HIRO could not be reached");
  });

  it("merges Horizon's events and the app's in time order, and sums up the LLM calls", () => {
    const own = horizonEvents([
      { at: new Date("2026-12-09T08:00:00Z"), app: "MAIL", status: "RECEIVED", note: null },
      { at: new Date("2026-12-09T08:00:01Z"), app: "HORSE", status: "STAGED", note: "took over the mail's card" },
      { at: new Date("2026-12-09T08:00:07Z"), app: "HORSE", status: "READY", note: "2 changes found." },
    ]);
    const dated = { at: "2026-12-08T11:00:00.000+00:00", source: "HORSE", kind: "mail", title: "The mail is dated" };
    const merged = mergeFlow(own, APP_EVENTS.map((e) => ({ ...e, source: "HORSE" })), [dated]).slice(1);
    expect(flowSummary([dated, ...merged]).seconds).toBe(7); // the mail's own date does not count
    expect(merged.map((e) => e.title)).toEqual([
      "Arrived in the Mailbox · reported by MAIL",
      "Waiting in the app (Staging) · reported by HORSE", // same moment: Horizon's first
      "HORSE received it from the mail handler",
      "compare: LLM call to groq (openai/gpt-oss-120b)",
      "check: LLM call to groq (openai/gpt-oss-20b) failed",
      "Ready for an employee to check · reported by HORSE",
    ]);
    expect(flowSummary(merged)).toEqual({
      seconds: 7, llmCalls: 2, failedLlmCalls: 1, inputTokens: 2500, outputTokens: 300,
      models: ["groq openai/gpt-oss-120b", "groq openai/gpt-oss-20b"],
    });
  });
});

/**
 * "Show the flow": a task's way through the system. Horizon's own view (its TaskEvents: every
 * status change, lib/taskEvents.ts) together with what the AI app reports about its run
 * (GET <app>/api/runs/<externalId>/flow: each read and step, which LLM was called, tokens,
 * corrections, stored). The app is found in AI_APPS (lib/demoServer.ts, demoApps).
 */
import { demoApps } from "./demoServer";

export type FlowLlm = { provider: string; model: string | null; input_tokens: number; output_tokens: number };

export type FlowEvent = {
  at: string; // ISO 8601
  source: string; // "Horizon" or the app's name
  kind: string; // status | mail | received | read | step | llm | ready | correction | stored
  title: string;
  detail?: string;
  seconds?: number;
  llm?: FlowLlm;
};

export type AppFlowReply = { events: FlowEvent[]; error: null } | { events: []; error: string };

/** The app's own account of a run. Never throws: an app that is down or too old gives an error text. */
export async function fetchAppFlow(
  appName: string,
  externalId: string,
  { timeoutMs = 4000, fetchFn = fetch, raw }: { timeoutMs?: number; fetchFn?: typeof fetch; raw?: string } = {},
): Promise<AppFlowReply> {
  const app = demoApps(raw).find((a) => a.name === appName.toUpperCase());
  if (!app) return { events: [], error: `${appName} is not in AI_APPS, so Horizon cannot ask it` };
  try {
    const res = await fetchFn(`${app.url}/api/runs/${encodeURIComponent(externalId)}/flow`, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (res.status === 404) return { events: [], error: `${appName} has no flow for this task (an older version, or the run is gone)` };
    if (!res.ok) return { events: [], error: `${appName} answered HTTP ${res.status}` };
    const body = (await res.json()) as { events?: Omit<FlowEvent, "source">[] };
    return { events: (body.events ?? []).map((e) => ({ ...e, source: appName.toUpperCase() })), error: null };
  } catch {
    return { events: [], error: `${appName} could not be reached` };
  }
}

const STATUS_TITLE: Record<string, string> = {
  RECEIVED: "Arrived in the Mailbox",
  PROCESSING: "The mail handler is reading the mail (Processing)",
  STAGED: "Waiting in the app (Staging)",
  RUNNING: "The app is reading it (Running)",
  READY: "Ready for an employee to check",
  FAILED: "Failure: needs a person",
  DONE: "Completed",
};

/** Horizon's own events as flow events. */
export function horizonEvents(events: { at: Date; app: string; status: string; note: string | null }[]): FlowEvent[] {
  return events.map((e) => ({
    at: e.at.toISOString(),
    source: "Horizon",
    kind: "status",
    title: `${STATUS_TITLE[e.status] ?? e.status} · reported by ${e.app}`,
    ...(e.note ? { detail: e.note } : {}),
  }));
}

/** Horizon's events and the app's, oldest first; at the same moment Horizon's come first. */
export function mergeFlow(...lists: FlowEvent[][]): FlowEvent[] {
  return lists
    .flat()
    .map((e, i) => ({ e, i }))
    .sort((a, b) => Date.parse(a.e.at) - Date.parse(b.e.at) || a.i - b.i)
    .map(({ e }) => e);
}

/** For the top of the timeline: how long it took in the system (from the Mailbox on: the date
 * written in the mail itself does not count), and the LLM calls with their tokens. */
export function flowSummary(events: FlowEvent[]) {
  const times = events.filter((e) => e.kind !== "mail").map((e) => Date.parse(e.at)).filter((t) => !Number.isNaN(t));
  const llm = events.filter((e) => e.kind === "llm" && e.llm);
  return {
    seconds: times.length > 1 ? (Math.max(...times) - Math.min(...times)) / 1000 : 0,
    llmCalls: llm.length,
    failedLlmCalls: llm.filter((e) => e.title.endsWith("failed")).length,
    inputTokens: llm.reduce((n, e) => n + (e.llm?.input_tokens ?? 0), 0),
    outputTokens: llm.reduce((n, e) => n + (e.llm?.output_tokens ?? 0), 0),
    models: [...new Set(llm.map((e) => `${e.llm!.provider} ${e.llm!.model ?? ""}`.trim()))],
  };
}

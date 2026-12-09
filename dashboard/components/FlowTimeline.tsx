"use client";

import type { FlowEvent } from "@/lib/appFlow";

const KIND_STYLE: Record<string, string> = {
  status: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  mail: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  received: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  read: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200",
  step: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  llm: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  ready: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  correction: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  stored: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
};

const KIND_LABEL: Record<string, string> = {
  status: "board", mail: "mail", received: "arrived", read: "read", step: "step", llm: "LLM call",
  ready: "finished", correction: "correction", stored: "stored",
};

function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toLocaleTimeString(undefined, {
    hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 1,
  } as Intl.DateTimeFormatOptions)}`;
}

function gap(ms: number): string {
  if (ms < 1000) return `+${ms} ms`;
  if (ms < 60_000) return `+${(ms / 1000).toFixed(1)} s`;
  if (ms < 3_600_000) return `+${Math.round(ms / 60_000)} min`;
  if (ms < 86_400_000) return `+${(ms / 3_600_000).toFixed(1)} h`;
  return `+${(ms / 86_400_000).toFixed(1)} days`;
}

/** The task's way through the system, oldest first: Horizon's events and the app's. */
export function FlowTimeline({ events }: { events: FlowEvent[] }) {
  if (events.length === 0) return <p className="text-sm text-slate-500">Nothing recorded yet.</p>;
  return (
    <ol className="relative border-l-2 border-slate-200 pl-5 dark:border-slate-700" aria-label="Flow">
      {events.map((e, i) => {
        const prev = i > 0 ? Date.parse(events[i - 1].at) : NaN;
        const step = Date.parse(e.at) - prev;
        return (
          <li key={i} className="relative mb-4 last:mb-0">
            <span
              className={`absolute top-1.5 -left-[27px] h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                e.kind === "llm" ? "bg-violet-500" : e.source === "Horizon" ? "bg-slate-400" : "bg-orange-400"
              }`}
              aria-hidden="true"
            />
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <time dateTime={e.at} className="font-mono">{clock(e.at)}</time>
              {!Number.isNaN(step) && step >= 0 && <span className="font-mono">{gap(step)}</span>}
              <span className="font-semibold text-slate-700 dark:text-slate-200">{e.source}</span>
              <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${KIND_STYLE[e.kind] ?? KIND_STYLE.step}`}>
                {KIND_LABEL[e.kind] ?? e.kind}
              </span>
              {typeof e.seconds === "number" && <span className="font-mono">took {e.seconds < 1 ? `${Math.round(e.seconds * 1000)} ms` : `${e.seconds.toFixed(1)} s`}</span>}
            </div>
            <p className="mt-0.5 text-sm font-medium text-slate-900 dark:text-white">{e.title}</p>
            {e.detail && <p className="mt-0.5 text-sm break-words text-slate-600 dark:text-slate-300">{e.detail}</p>}
          </li>
        );
      })}
    </ol>
  );
}

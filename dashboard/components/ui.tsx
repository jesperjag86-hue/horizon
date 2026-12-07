/**
 * Shared look of the dashboard: colors per stage and per app, the app badge,
 * the logo. Light and dark mode (follows the system setting).
 */
import type { Stage } from "@/lib/board";

/** Per stage: the dot, the card's left edge, and a soft tint for headers. */
export const STAGE_STYLE: Record<Stage, { dot: string; edge: string; soft: string; text: string }> = {
  mailbox: { dot: "bg-sky-500", edge: "border-l-sky-500", soft: "bg-sky-50 dark:bg-sky-950/40", text: "text-sky-700 dark:text-sky-300" },
  processing: { dot: "bg-indigo-500", edge: "border-l-indigo-500", soft: "bg-indigo-50 dark:bg-indigo-950/40", text: "text-indigo-700 dark:text-indigo-300" },
  staging: { dot: "bg-slate-400", edge: "border-l-slate-400", soft: "bg-slate-100 dark:bg-slate-800/60", text: "text-slate-600 dark:text-slate-300" },
  running: { dot: "bg-orange-500", edge: "border-l-orange-500", soft: "bg-orange-50 dark:bg-orange-950/40", text: "text-orange-700 dark:text-orange-300" },
  ready: { dot: "bg-emerald-500", edge: "border-l-emerald-500", soft: "bg-emerald-50 dark:bg-emerald-950/40", text: "text-emerald-700 dark:text-emerald-300" },
  failure: { dot: "bg-amber-500", edge: "border-l-amber-500", soft: "bg-amber-50 dark:bg-amber-950/40", text: "text-amber-700 dark:text-amber-300" },
  overdue: { dot: "bg-red-500", edge: "border-l-red-500", soft: "bg-red-50 dark:bg-red-950/40", text: "text-red-700 dark:text-red-300" },
  done: { dot: "bg-zinc-400", edge: "border-l-zinc-300 dark:border-l-zinc-600", soft: "bg-zinc-50 dark:bg-zinc-900", text: "text-zinc-600 dark:text-zinc-400" },
};

/** The same colors as the AI apps' own pages. */
const APP_COLOR: Record<string, string> = {
  HIRO: "bg-blue-700",
  HIPPO: "bg-violet-600",
  HORSE: "bg-teal-700",
  HARE: "bg-rose-600",
  MAIL: "bg-sky-600",
};

export function AppBadge({ name }: { name: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-white ${APP_COLOR[name] ?? "bg-slate-700"}`}
    >
      {name === "MAIL" && <span aria-hidden>✉</span>}
      {name}
    </span>
  );
}

/** The task's short id ("#by6f"), easy to select and copy. */
export function ShortId({ id, className = "" }: { id: string; className?: string }) {
  return (
    <span title="Task id: search for it, or open /t/<id>" className={`font-mono text-[11px] tracking-wide text-slate-400 select-all dark:text-slate-500 ${className}`}>
      #{id}
    </span>
  );
}

export function StageDot({ stage, pulse = false }: { stage: Stage; pulse?: boolean }) {
  return (
    <span className="relative inline-flex h-2.5 w-2.5">
      {pulse && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${STAGE_STYLE[stage].dot}`} />}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${STAGE_STYLE[stage].dot}`} />
    </span>
  );
}

export function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-orange-500 border-t-transparent"
    />
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 text-sm font-bold text-white shadow-sm">
        H
      </span>
      <span className="text-lg font-semibold tracking-tight">Horizon</span>
    </span>
  );
}

/** A white (dark: slate) panel. */
export const panel = "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";
/** Secondary button. */
export const button =
  "rounded-md border border-slate-300 bg-white px-3 py-1 text-sm text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700";
/** Primary button. */
export const primaryButton =
  "rounded-md bg-slate-900 font-medium text-white hover:bg-slate-700 disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200";
/** Text input. */
export const input =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:focus:border-slate-400";

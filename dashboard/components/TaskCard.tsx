import Link from "next/link";
import { ageText, cardSummary, isInFlight, mailSender, openInAppLabel, openTarget, STAGES } from "@/lib/board";
import type { BoardTask } from "@/lib/boardTasks";
import { AppBadge, ShortId, Spinner, STAGE_STYLE, StageDot } from "./ui";

export function StageChip({ task }: { task: BoardTask }) {
  return (
    <span className={`flex items-center gap-1.5 text-xs font-medium ${STAGE_STYLE[task.stage].text}`}>
      <StageDot stage={task.stage} pulse={isInFlight(task.status)} />
      {STAGES[task.stage].title}
    </span>
  );
}

/**
 * Results are stored in the AI app, not in Horizon. This button takes the
 * employee to the AI app's result page (or, for a mail, the mail handler's
 * page); storing or routing there moves the task on.
 */
export function OpenInAppButton({
  task,
  size = "sm",
  demoUser,
}: {
  task: BoardTask;
  size?: "sm" | "md";
  /** Demo mode: the logged-in user's email, so the app opens the task without a login. */
  demoUser?: string | null;
}) {
  const target = openTarget(task, `/tasks/${task.id}`, demoUser);
  if (!target.inApp) return null;
  const pad = size === "md" ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-1 text-xs";
  const primary = task.stage === "ready" || task.stage === "overdue" || task.stage === "failure";
  return (
    <a
      href={target.href}
      target="_blank"
      rel="noreferrer"
      className={`inline-block rounded-md font-medium whitespace-nowrap ${pad} ${
        primary
          ? "bg-slate-900 text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
      }`}
    >
      {openInAppLabel(task.appName, task.status)} ↗
    </a>
  );
}

/** File names break at "_" and "-" rather than mid-word. */
function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[_-])/);
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {p}
          {i < parts.length - 1 && <wbr />}
        </span>
      ))}
    </>
  );
}

/** One task on the board: what it shows depends on its stage. */
export function TaskCard({ task, now, demoUser }: { task: BoardTask; now: Date; demoUser?: string | null }) {
  const target = openTarget(task, `/tasks/${task.id}`, demoUser);
  const mail = task.appName === "MAIL";
  const inFlight = isInFlight(task.status);
  const summary = cardSummary(task);
  const sender = mail ? mailSender(task.description) : null;
  // The title link is stretched over the whole card, so clicking anywhere opens
  // the task; the button sits above it (z-10).
  const stretch = "after:absolute after:inset-0 hover:underline";

  return (
    <article
      className={`group relative rounded-lg border border-l-4 border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-px hover:shadow-md dark:border-slate-800 dark:bg-slate-900 ${STAGE_STYLE[task.stage].edge}`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <AppBadge name={task.appName} />
        <span className="relative z-10 flex items-center gap-1.5">
          <ShortId id={task.shortId} />
          {task.stage === "running" && <Spinner />}
          {task.stage === "staging" && <span className="text-xs text-slate-400" title="Waiting to be read">⏳</span>}
        </span>
      </div>
      <h3 className="text-sm leading-snug font-medium break-words">
        {target.inApp ? (
          <a href={target.href} target="_blank" rel="noreferrer" className={stretch}>
            <Breakable text={task.title} />
          </a>
        ) : (
          <Link href={target.href} className={stretch}>
            <Breakable text={task.title} />
          </Link>
        )}
      </h3>
      {sender && <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">from {sender}</p>}
      {summary && !inFlight && (
        <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed break-words text-slate-600 dark:text-slate-300">
          {summary.kind === "result" && !mail && <strong className="font-semibold text-slate-900 dark:text-white">Result: </strong>}
          {summary.text}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[11px] ${task.stage === "overdue" ? "font-medium text-red-600 dark:text-red-400" : "text-slate-500 dark:text-slate-400"}`}>
          {ageText(task, now)}
        </span>
        {!inFlight && (
          <div className="relative z-10">
            <OpenInAppButton task={task} demoUser={demoUser} />
          </div>
        )}
      </div>
    </article>
  );
}

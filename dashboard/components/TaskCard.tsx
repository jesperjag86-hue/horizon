import Link from "next/link";
import { STATUS_LABEL, ageText, cardSummary, openInAppLabel, openTarget, type TaskColor } from "@/lib/board";
import type { BoardTask } from "@/lib/boardTasks";

/** Tailwind classes per color. Labels and texts come from lib/board.ts. */
export const COLOR_STYLES: Record<TaskColor, { card: string; dot: string }> = {
  red: { card: "border-red-300 bg-red-50", dot: "bg-red-500" },
  orange: { card: "border-orange-300 bg-orange-50", dot: "bg-orange-500" },
  green: { card: "border-green-300 bg-green-50", dot: "bg-green-500" },
  grey: { card: "border-slate-200 bg-slate-50", dot: "bg-slate-400" },
};

export function StatusChip({ color }: { color: TaskColor }) {
  return (
    <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
      <span className={`h-2.5 w-2.5 rounded-full ${COLOR_STYLES[color].dot}`} />
      {STATUS_LABEL[color]}
    </span>
  );
}

export function AppBadge({ name }: { name: string }) {
  return (
    <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold tracking-wide text-white">{name}</span>
  );
}

/**
 * Results are stored in the AI app, not in Horizon. This button takes the
 * employee to the AI app's result page; storing there completes the task.
 */
export function OpenInAppButton({
  task,
  size = "sm",
  demoUser,
}: {
  task: BoardTask;
  size?: "sm" | "md";
  /** Demo mode: the logged-in user's email, so the AI app opens the task without a login. */
  demoUser?: string | null;
}) {
  const target = openTarget(task, `/tasks/${task.id}`, demoUser);
  if (!target.inApp) return null;
  const pad = size === "md" ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-1 text-xs";
  const primary = task.status !== "DONE";
  return (
    <a
      href={target.href}
      target="_blank"
      rel="noreferrer"
      className={`inline-block rounded-md font-medium ${pad} ${
        primary ? "bg-slate-900 text-white hover:bg-slate-700" : "border border-slate-300 bg-white hover:bg-slate-50"
      }`}
    >
      {openInAppLabel(task.appName, task.status)} ↗
    </a>
  );
}

export function TaskCard({ task, now, demoUser }: { task: BoardTask; now: Date; demoUser?: string | null }) {
  // A ready or completed task opens the AI app's result page; a running one opens Horizon's task page.
  const target = openTarget(task, `/tasks/${task.id}`, demoUser);
  const linkClass = "after:absolute after:inset-0 hover:underline";
  const title = (
    <h3 className="font-medium [overflow-wrap:anywhere]">
      {target.inApp ? (
        <a href={target.href} target="_blank" rel="noreferrer" className={linkClass}>
          {task.title}
        </a>
      ) : (
        <Link href={target.href} className={linkClass}>
          {task.title}
        </Link>
      )}
    </h3>
  );

  // While the AI app is processing: just the app and the file name.
  if (task.status === "RUNNING") {
    return (
      <article
        className={`relative rounded-lg border p-4 shadow-sm transition-[background-color,border-color,box-shadow] duration-500 hover:shadow-md ${COLOR_STYLES[task.color].card}`}
      >
        <div className="mb-2">
          <AppBadge name={task.appName} />
        </div>
        {title}
      </article>
    );
  }

  const summary = cardSummary(task);
  return (
    // The title link is stretched over the whole card, so clicking anywhere
    // opens the task page; the buttons sit above it (z-10).
    <article
      className={`relative rounded-lg border p-4 shadow-sm transition-[background-color,border-color,box-shadow] duration-500 hover:shadow-md ${COLOR_STYLES[task.color].card}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <AppBadge name={task.appName} />
        <StatusChip color={task.color} />
      </div>
      {title}
      {summary && (
        <p className="mt-1 line-clamp-3 text-sm break-words text-slate-600">
          {summary.kind === "result" && <strong className="font-semibold text-slate-900">Result: </strong>}
          {summary.text}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">{ageText(task, now)}</span>
        <div className="relative z-10 flex gap-2">
          <OpenInAppButton task={task} demoUser={demoUser} />
        </div>
      </div>
    </article>
  );
}

import Link from "next/link";
import { completeTask, reopenTask } from "@/app/actions";
import { STATUS_LABEL, ageText, taskAction, type TaskColor } from "@/lib/board";
import type { BoardTask } from "@/lib/boardTasks";
import { ProgressBar } from "./ProgressBar";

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

/** Mark complete / Reopen, depending on the task's status. */
export function TaskActionButton({ task, size = "sm" }: { task: BoardTask; size?: "sm" | "md" }) {
  const action = taskAction(task.status);
  const pad = size === "md" ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-1 text-xs";
  if (action === "complete") {
    return (
      <form action={completeTask.bind(null, task.id)}>
        <button className={`rounded-md bg-slate-900 font-medium text-white hover:bg-slate-700 ${pad}`}>
          Mark complete
        </button>
      </form>
    );
  }
  if (action === "reopen") {
    return (
      <form action={reopenTask.bind(null, task.id)}>
        <button className={`rounded-md border border-slate-300 bg-white hover:bg-slate-50 ${pad}`}>Reopen</button>
      </form>
    );
  }
  return null;
}

export function TaskCard({ task, now }: { task: BoardTask; now: Date }) {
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
      <h3 className="font-medium break-words">
        <Link href={`/tasks/${task.id}`} className="after:absolute after:inset-0 hover:underline">
          {task.title}
        </Link>
      </h3>
      {task.result ? (
        <p className="mt-1 line-clamp-3 text-sm break-words text-slate-600">
          <strong className="font-semibold text-slate-900">Result:</strong> {task.result}
        </p>
      ) : (
        task.description && (
          <p className="mt-1 line-clamp-3 text-sm break-words text-slate-600">{task.description}</p>
        )
      )}
      {task.progress !== null && <ProgressBar value={task.progress} className="mt-2.5 h-1" />}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">{ageText(task, now)}</span>
        <div className="relative z-10 flex gap-2">
          {task.resultUrl && (
            <a
              href={task.resultUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs hover:bg-slate-50"
            >
              Open result
            </a>
          )}
          <TaskActionButton task={task} />
        </div>
      </div>
    </article>
  );
}

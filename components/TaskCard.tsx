import { completeTask, reopenTask } from "@/app/actions";
import { STATUS_LABEL, ageText, taskAction, type TaskColor } from "@/lib/board";

/** Tailwind classes per color. Labels and texts come from lib/board.ts. */
const COLOR_STYLES: Record<TaskColor, { card: string; dot: string }> = {
  red: { card: "border-red-300 bg-red-50", dot: "bg-red-500" },
  orange: { card: "border-orange-300 bg-orange-50", dot: "bg-orange-500" },
  green: { card: "border-green-300 bg-green-50", dot: "bg-green-500" },
  grey: { card: "border-slate-200 bg-slate-50", dot: "bg-slate-400" },
};

export type BoardTask = {
  id: string;
  title: string;
  description: string | null;
  resultUrl: string | null;
  status: string;
  appName: string;
  color: TaskColor;
  createdAt: Date;
  readyAt: Date | null;
  completedAt: Date | null;
  completedBy: string | null;
};

export function TaskCard({ task, now }: { task: BoardTask; now: Date }) {
  const style = COLOR_STYLES[task.color];
  const action = taskAction(task.status);

  return (
    <article className={`rounded-lg border p-4 shadow-sm ${style.card}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold tracking-wide text-white">
          {task.appName}
        </span>
        <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
          {STATUS_LABEL[task.color]}
        </span>
      </div>
      <h3 className="font-medium break-words">{task.title}</h3>
      {task.description && (
        <p className="mt-1 line-clamp-3 text-sm break-words text-slate-600">{task.description}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">{ageText(task, now)}</span>
        <div className="flex gap-2">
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
          {action === "complete" && (
            <form action={completeTask.bind(null, task.id)}>
              <button className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700">
                Mark complete
              </button>
            </form>
          )}
          {action === "reopen" && (
            <form action={reopenTask.bind(null, task.id)}>
              <button className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs hover:bg-slate-50">
                Reopen
              </button>
            </form>
          )}
        </div>
      </div>
    </article>
  );
}

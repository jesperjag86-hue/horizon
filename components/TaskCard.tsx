import { completeTask, reopenTask } from "@/app/actions";
import type { TaskColor } from "@/lib/taskColor";

const COLOR_STYLES: Record<TaskColor, { card: string; dot: string; label: string }> = {
  red: { card: "border-red-300 bg-red-50", dot: "bg-red-500", label: "Overdue" },
  orange: { card: "border-orange-300 bg-orange-50", dot: "bg-orange-500", label: "Running" },
  green: { card: "border-green-300 bg-green-50", dot: "bg-green-500", label: "Ready" },
  grey: { card: "border-slate-200 bg-slate-50", dot: "bg-slate-400", label: "Completed" },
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
  completedByName: string | null;
};

function timeAgo(date: Date, now: Date) {
  const mins = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function TaskCard({ task, now }: { task: BoardTask; now: Date }) {
  const style = COLOR_STYLES[task.color];
  const ageText =
    task.status === "DONE" && task.completedAt
      ? `Completed ${timeAgo(task.completedAt, now)}${task.completedByName ? ` by ${task.completedByName}` : ""}`
      : task.status === "READY" && task.readyAt
        ? `Ready ${timeAgo(task.readyAt, now)}`
        : `Started ${timeAgo(task.createdAt, now)}`;

  return (
    <article className={`rounded-lg border p-4 shadow-sm ${style.card}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold tracking-wide text-white">
          {task.appName}
        </span>
        <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
          {style.label}
        </span>
      </div>
      <h3 className="font-medium break-words">{task.title}</h3>
      {task.description && (
        <p className="mt-1 line-clamp-3 text-sm break-words text-slate-600">{task.description}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">{ageText}</span>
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
          {task.status === "READY" && (
            <form action={completeTask.bind(null, task.id)}>
              <button className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700">
                Mark complete
              </button>
            </form>
          )}
          {task.status === "DONE" && (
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

import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { TASK_APPS } from "@/lib/constants";
import { COLUMNS, groupIntoColumns, type TaskColor } from "@/lib/board";
import { loadTasks, toBoardTask } from "@/lib/boardTasks";
import { isDemoMode } from "@/lib/demoMode";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DemoControls } from "@/components/DemoControls";
import { Header } from "@/components/Header";
import { TaskCard } from "@/components/TaskCard";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ app?: string; view?: string }>;

/** How many recently completed tasks the Completed column shows. */
const COMPLETED_IN_COLUMN = 10;

/** Column dot color. Titles, hints and order come from lib/board.ts. */
const ACCENT: Record<TaskColor, string> = {
  red: "bg-red-500",
  green: "bg-green-500",
  orange: "bg-orange-500",
  grey: "bg-slate-400",
};

export default async function BoardPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const appFilter = TASK_APPS.find((a) => a === params.app);
  const showAllCompleted = params.view === "completed";
  const now = new Date();
  const demo = isDemoMode();
  const demoUser = demo ? session.user.email : null;
  const appWhere = appFilter ? { app: { name: appFilter } } : {};

  const [openRows, doneRows, doneTotal] = await Promise.all([
    showAllCompleted ? [] : loadTasks({ status: { not: "DONE" }, ...appWhere }, { createdAt: "asc" }),
    loadTasks(
      { status: "DONE", ...appWhere },
      { completedAt: "desc" },
      showAllCompleted ? 200 : COMPLETED_IN_COLUMN,
    ),
    db.task.count({ where: { status: "DONE", ...appWhere } }),
  ]);

  const tasks = [...openRows, ...doneRows].map((t) => toBoardTask(t, now));
  const columns = groupIntoColumns(tasks, now);

  const href = (next: { app?: string | null; view?: string | null }) => {
    const q = new URLSearchParams();
    const app = next.app === undefined ? appFilter : next.app;
    const view = next.view === undefined ? (showAllCompleted ? "completed" : null) : next.view;
    if (app) q.set("app", app);
    if (view) q.set("view", view);
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };

  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${
      active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white hover:bg-slate-50"
    }`;

  return (
    <>
      {!demo && <AutoRefresh seconds={30} />}
      <Header
        name={session.user.name ?? session.user.email ?? ""}
        isAdmin={session.user.role === "ADMIN"}
        demo={demo}
      />
      <main className="mx-auto max-w-7xl px-4 py-6">
        {demo && <DemoControls />}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Link href={href({ app: null })} className={pill(!appFilter)}>
              All apps
            </Link>
            {TASK_APPS.map((a) => (
              <Link key={a} href={href({ app: a })} className={pill(appFilter === a)}>
                {a}
              </Link>
            ))}
          </div>
          {showAllCompleted && (
            <Link href={href({ view: null })} className="text-sm text-slate-600 hover:text-slate-900">
              ← Back to board
            </Link>
          )}
        </div>

        {showAllCompleted ? (
          <section>
            <h2 className="mb-3 font-semibold">All completed tasks ({doneTotal})</h2>
            {tasks.length === 0 ? (
              <p className="text-sm text-slate-500">No completed tasks yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tasks.map((t) => (
                  <TaskCard key={t.id} task={t} now={now} demoUser={demoUser} />
                ))}
              </div>
            )}
          </section>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((col) => {
              const isDone = col.color === "grey";
              const list = columns[col.color];
              const count = isDone ? doneTotal : list.length;
              return (
                <section key={col.color}>
                  <div className="mb-3 flex items-center gap-2">
                    <span className={`h-3 w-3 rounded-full ${ACCENT[col.color]}`} />
                    <h2 className="font-semibold">
                      {col.title} <span className="text-slate-400">({count})</span>
                    </h2>
                  </div>
                  <p className="mb-3 text-xs text-slate-500">{col.hint}</p>
                  <div className="space-y-3">
                    {list.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">
                        Nothing here
                      </p>
                    ) : (
                      list.map((t) => <TaskCard key={t.id} task={t} now={now} demoUser={demoUser} />)
                    )}
                    {isDone && doneTotal > list.length && (
                      <Link
                        href={href({ view: "completed" })}
                        className="block text-center text-sm text-slate-600 hover:text-slate-900"
                      >
                        See all {doneTotal} completed →
                      </Link>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { AI_APPS } from "@/lib/constants";
import { taskColor, type TaskColor } from "@/lib/taskColor";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Header } from "@/components/Header";
import { TaskCard, type BoardTask } from "@/components/TaskCard";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ app?: string; view?: string }>;

const COLUMNS: { color: TaskColor; title: string; hint: string; accent: string }[] = [
  { color: "red", title: "Overdue", hint: "Ready for more than 3 days", accent: "bg-red-500" },
  { color: "green", title: "Ready", hint: "Waiting for an employee", accent: "bg-green-500" },
  { color: "orange", title: "Running", hint: "AI is still working", accent: "bg-orange-500" },
];

export default async function BoardPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const appFilter = AI_APPS.find((a) => a === params.app);
  const showCompleted = params.view === "completed";
  const now = new Date();

  const rows = await db.task.findMany({
    where: {
      status: showCompleted ? "DONE" : { not: "DONE" },
      ...(appFilter ? { app: { name: appFilter } } : {}),
    },
    include: { app: true, completedBy: { select: { name: true } } },
    orderBy: showCompleted ? { completedAt: "desc" } : { createdAt: "asc" },
    take: showCompleted ? 200 : undefined,
  });

  const tasks: BoardTask[] = rows.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    resultUrl: t.resultUrl,
    status: t.status,
    appName: t.app.name,
    color: taskColor(t, now),
    createdAt: t.createdAt,
    readyAt: t.readyAt,
    completedAt: t.completedAt,
    completedByName: t.completedBy?.name ?? null,
  }));

  const counts = { red: 0, orange: 0, green: 0, grey: 0 } as Record<TaskColor, number>;
  for (const t of tasks) counts[t.color]++;

  const href = (next: { app?: string | null; view?: string | null }) => {
    const q = new URLSearchParams();
    const app = next.app === undefined ? appFilter : next.app;
    const view = next.view === undefined ? (showCompleted ? "completed" : null) : next.view;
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
      <AutoRefresh seconds={30} />
      <Header name={session.user.name ?? session.user.email ?? ""} isAdmin={session.user.role === "ADMIN"} />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Link href={href({ app: null })} className={pill(!appFilter)}>
              All apps
            </Link>
            {AI_APPS.map((a) => (
              <Link key={a} href={href({ app: a })} className={pill(appFilter === a)}>
                {a}
              </Link>
            ))}
          </div>
          <div className="flex gap-2">
            <Link href={href({ view: null })} className={pill(!showCompleted)}>
              Open tasks
            </Link>
            <Link href={href({ view: "completed" })} className={pill(showCompleted)}>
              Completed
            </Link>
          </div>
        </div>

        {showCompleted ? (
          <section>
            <h2 className="mb-3 font-semibold">Completed ({tasks.length})</h2>
            {tasks.length === 0 ? (
              <p className="text-sm text-slate-500">No completed tasks yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tasks.map((t) => (
                  <TaskCard key={t.id} task={t} now={now} />
                ))}
              </div>
            )}
          </section>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {COLUMNS.map((col) => {
              const list = tasks
                .filter((t) => t.color === col.color)
                // Oldest first: the task that has waited longest is on top.
                .sort((a, b) => (a.readyAt ?? a.createdAt).getTime() - (b.readyAt ?? b.createdAt).getTime());
              return (
                <section key={col.color}>
                  <div className="mb-3 flex items-center gap-2">
                    <span className={`h-3 w-3 rounded-full ${col.accent}`} />
                    <h2 className="font-semibold">
                      {col.title} <span className="text-slate-400">({counts[col.color]})</span>
                    </h2>
                  </div>
                  <p className="mb-3 text-xs text-slate-500">{col.hint}</p>
                  <div className="space-y-3">
                    {list.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">
                        Nothing here
                      </p>
                    ) : (
                      list.map((t) => <TaskCard key={t.id} task={t} now={now} />)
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

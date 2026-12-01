import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { DETAIL_TEXT, ageText, taskFacts } from "@/lib/board";
import { loadTask, toBoardTask } from "@/lib/boardTasks";
import { isDemoMode } from "@/lib/demoMode";
import { isDemoPaused } from "@/lib/demoServer";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DemoControls } from "@/components/DemoControls";
import { Header } from "@/components/Header";
import { ProgressBar } from "@/components/ProgressBar";
import { AppBadge, StatusChip, TaskActionButton } from "@/components/TaskCard";

export const dynamic = "force-dynamic";

const HEAD_STYLES = {
  red: "border-red-300 bg-red-50",
  orange: "border-orange-300 bg-orange-50",
  green: "border-green-300 bg-green-50",
  grey: "border-slate-200 bg-white",
} as const;

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4 rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ComingSoon({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
      <strong className="mb-1 block text-slate-900">{DETAIL_TEXT.comingSoon}</strong>
      {children}
    </div>
  );
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;
  const demo = isDemoMode();
  const now = new Date();
  const row = await loadTask(id);
  const task = row ? toBoardTask(row, now, demo) : null;

  return (
    <>
      {!demo && <AutoRefresh seconds={30} />}
      <Header
        name={session.user.name ?? session.user.email ?? ""}
        isAdmin={session.user.role === "ADMIN"}
        demo={demo}
      />
      <main className="mx-auto max-w-7xl px-4 py-6">
        {demo && <DemoControls paused={isDemoPaused()} />}
        <div className="mx-auto max-w-3xl">
          <Link href="/" className="mb-4 inline-block text-sm text-slate-500 hover:text-slate-900">
            ← Back to board
          </Link>

          {!task ? (
            <Panel title="Task not found">
              <p className="text-slate-600">This task no longer exists. It may have been removed when the demo was reset.</p>
            </Panel>
          ) : (
            <>
              <div
                className={`mb-4 rounded-xl border p-5 transition-colors duration-500 ${HEAD_STYLES[task.color]}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <AppBadge name={task.appName} />
                  <StatusChip color={task.color} />
                </div>
                <h1 className="mt-2.5 mb-1 text-2xl font-semibold break-words">{task.title}</h1>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm text-slate-500">{ageText(task, now)}</span>
                  <TaskActionButton task={task} size="md" />
                </div>
              </div>

              <Panel title="Task">
                {task.description && <p className="mb-4 leading-relaxed text-slate-700">{task.description}</p>}
                <dl className="grid grid-cols-[max-content_1fr] gap-x-5 gap-y-2 text-sm">
                  {taskFacts({ ...task, app: task.appName }, now).map((f) => (
                    <div key={f.label} className="contents">
                      <dt className="text-slate-500">{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>

              <Panel title="Process">
                {task.status === "RUNNING" && (
                  <div className="mb-3 flex items-center gap-3 text-sm text-orange-800">
                    <span>{DETAIL_TEXT.working(task.appName)}</span>
                    {task.progress !== null && (
                      <>
                        <ProgressBar value={task.progress} className="h-1.5 flex-1" />
                        <span>{task.progress}%</span>
                      </>
                    )}
                  </div>
                )}
                <ComingSoon>{DETAIL_TEXT.process(task.appName)}</ComingSoon>
              </Panel>

              <Panel title="Result">
                {task.resultUrl && (
                  <a
                    href={task.resultUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mb-3 inline-block rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
                  >
                    Open result ↗
                  </a>
                )}
                {task.result ? (
                  <p className="rounded-md border-l-4 border-green-500 bg-green-50 px-4 py-3 leading-relaxed">
                    {task.result}
                  </p>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
                    {task.status === "RUNNING" && <strong className="mb-1 block text-slate-900">Not ready yet</strong>}
                    {DETAIL_TEXT.result(task.appName, task.status === "RUNNING")}
                  </div>
                )}
              </Panel>
            </>
          )}
        </div>
      </main>
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { DETAIL_TEXT, ageText, isInFlight, taskFacts } from "@/lib/board";
import { loadTask, toBoardTask } from "@/lib/boardTasks";
import { isDemoMode, mayUseDemoControls } from "@/lib/demoMode";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DemoControls } from "@/components/DemoControls";
import { Header } from "@/components/Header";
import { OpenInAppButton, StageChip } from "@/components/TaskCard";
import { AppBadge, STAGE_STYLE, ShortId, Spinner, panel } from "@/components/ui";

export const dynamic = "force-dynamic";

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={`${panel} mb-4 p-5`}>
      <h2 className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{title}</h2>
      {children}
    </section>
  );
}

const placeholder =
  "rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { id } = await params;
  const demo = isDemoMode();
  const controls = mayUseDemoControls(session.user.role);
  const now = new Date();
  const row = await loadTask(id);
  const task = row ? toBoardTask(row, now) : null;
  const inFlight = task ? isInFlight(task.status) : false;

  return (
    <>
      {!controls && <AutoRefresh seconds={10} />}
      <Header name={session.user.name ?? session.user.email ?? ""} isAdmin={session.user.role === "ADMIN"} demo={demo} />
      <main className="mx-auto max-w-[1700px] px-4 py-5">
        {controls && <DemoControls />}
        <div className="mx-auto max-w-3xl">
          <Link href="/" className="mb-4 inline-block text-sm text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
            ← Back to board
          </Link>

          {!task ? (
            <Panel title="Task not found">
              <p className="text-slate-600 dark:text-slate-300">This task no longer exists. It may have been removed when the demo was reset.</p>
            </Panel>
          ) : (
            <>
              <div className={`${panel} mb-4 border-l-4 p-5 ${STAGE_STYLE[task.stage].edge}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <AppBadge name={task.appName} />
                    <ShortId id={task.shortId} className="!text-sm" />
                  </span>
                  <StageChip task={task} />
                </div>
                <h1 className="mt-3 mb-1 text-2xl font-semibold tracking-tight break-words">{task.title}</h1>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm text-slate-500 dark:text-slate-400">{ageText(task, now)}</span>
                  <OpenInAppButton task={task} size="md" demoUser={demo ? session.user.email : null} />
                </div>
              </div>

              <Panel title="Task">
                {task.description && <p className="mb-4 leading-relaxed text-slate-700 dark:text-slate-300">{task.description}</p>}
                <dl className="grid grid-cols-[max-content_1fr] gap-x-5 gap-y-2 text-sm">
                  {taskFacts({ ...task, app: task.appName }, now).map((f) => (
                    <div key={f.label} className="contents">
                      <dt className="text-slate-500 dark:text-slate-400">{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>

              <Panel title="Process">
                {inFlight && task.appName !== "MAIL" && (
                  <div className="mb-3 flex items-center gap-2 text-sm text-orange-700 dark:text-orange-300">
                    {task.stage === "running" && <Spinner />}
                    <span>{task.stage === "staging" ? `Waiting for ${task.appName} to start reading…` : DETAIL_TEXT.working(task.appName)}</span>
                  </div>
                )}
                <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">{DETAIL_TEXT.process(task.appName)}</p>
                <Link
                  href={`/tasks/${task.id}/flow`}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  Show the flow →
                </Link>
              </Panel>

              <Panel title={task.appName === "MAIL" ? "Outcome" : "Result"}>
                {task.result ? (
                  <>
                    <p className={`rounded-md border-l-4 px-4 py-3 leading-relaxed ${STAGE_STYLE[task.stage].edge} ${STAGE_STYLE[task.stage].soft}`}>
                      {task.result}
                    </p>
                    {task.appName !== "MAIL" && (
                      <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                        {task.status === "DONE"
                          ? `The result is stored in ${task.appName}.`
                          : `Open ${task.appName} to check the result and store it. Storing it there moves this task to Completed.`}
                      </p>
                    )}
                  </>
                ) : (
                  <div className={placeholder}>
                    {inFlight && <strong className="mb-1 block text-slate-900 dark:text-white">Not ready yet</strong>}
                    {task.appName === "MAIL"
                      ? "The mail handler is still working on this mail."
                      : DETAIL_TEXT.result(task.appName, inFlight)}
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

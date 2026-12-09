import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { fetchAppFlow, flowSummary, horizonEvents, mergeFlow, type FlowEvent } from "@/lib/appFlow";
import { db } from "@/lib/db";
import { FlowTimeline } from "@/components/FlowTimeline";
import { Header } from "@/components/Header";
import { AppBadge, ShortId, panel } from "@/components/ui";
import { isDemoMode } from "@/lib/demoMode";

export const dynamic = "force-dynamic";

/** "Show the flow": the task's way through the system, from the mailbox to stored. */
export default async function FlowPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { id } = await params;
  const task = await db.task.findUnique({
    where: { id },
    include: { app: true, events: { orderBy: { at: "asc" } }, completedBy: { select: { name: true } } },
  });

  let events: FlowEvent[] = [];
  let appError: string | null = null;
  if (task) {
    const own = horizonEvents(task.events);
    if (own.length === 0) {
      // A task from before Horizon recorded its events: what its timestamps say.
      own.push({ at: task.createdAt.toISOString(), source: "Horizon", kind: "status", title: "Card created (from the task's timestamps)" });
      if (task.readyAt) own.push({ at: task.readyAt.toISOString(), source: "Horizon", kind: "status", title: "Ready for an employee to check" });
      if (task.completedAt) {
        const who = task.completedBy?.name ?? task.completedByName;
        own.push({ at: task.completedAt.toISOString(), source: "Horizon", kind: "status", title: `Completed${who ? ` by ${who}` : ""}` });
      }
    }
    const fromApp = task.app.name === "MAIL" ? { events: [], error: null } : await fetchAppFlow(task.app.name, task.externalId);
    appError = fromApp.error;
    events = mergeFlow(own, fromApp.events);
  }
  const summary = flowSummary(events);

  return (
    <>
      <Header name={session.user.name ?? session.user.email ?? ""} isAdmin={session.user.role === "ADMIN"} demo={isDemoMode()} />
      <main className="mx-auto max-w-3xl px-4 py-5">
        <Link href={`/tasks/${id}`} className="mb-4 inline-block text-sm text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
          ← Back to the task
        </Link>
        {!task ? (
          <section className={`${panel} p-5`}>This task no longer exists.</section>
        ) : (
          <>
            <section className={`${panel} mb-4 p-5`}>
              <div className="flex items-center gap-2">
                <AppBadge name={task.app.name} />
                {task.shortId && <ShortId id={task.shortId} className="!text-sm" />}
              </div>
              <h1 className="mt-2 text-xl font-semibold tracking-tight break-words">The flow: {task.title}</h1>
              <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-5 gap-y-1 text-sm">
                <dt className="text-slate-500">Time in the system</dt>
                <dd>{summary.seconds < 60 ? `${summary.seconds.toFixed(1)} s` : `${(summary.seconds / 60).toFixed(1)} min`}</dd>
                <dt className="text-slate-500">LLM calls</dt>
                <dd>
                  {summary.llmCalls === 0
                    ? "none"
                    : `${summary.llmCalls}${summary.failedLlmCalls ? ` (${summary.failedLlmCalls} failed)` : ""} · ${summary.models.join(", ")}`}
                </dd>
                {summary.llmCalls > 0 && (
                  <>
                    <dt className="text-slate-500">Tokens</dt>
                    <dd>{summary.inputTokens.toLocaleString()} in · {summary.outputTokens.toLocaleString()} out</dd>
                  </>
                )}
              </dl>
              {appError && (
                <p role="alert" className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                  Only Horizon&apos;s part is shown: {appError}.
                </p>
              )}
            </section>
            <section className={`${panel} p-5`}>
              <FlowTimeline events={events} />
              <p className="mt-4 text-xs text-slate-500">
                Grey: Horizon&apos;s board. Orange: {task.app.name}&apos;s own steps. Purple: a call to a language model. Times in your time zone.
              </p>
            </section>
          </>
        )}
      </main>
    </>
  );
}

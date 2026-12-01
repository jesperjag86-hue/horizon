import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { AI_APPS } from "@/lib/constants";
import { formatDateTime, visibleResult } from "@/lib/board";
import { DEMO_APP_INFO } from "@/lib/demoData";
import { isDemoMode } from "@/lib/demoMode";
import { storeDemoTask } from "@/app/demo/actions";

export const dynamic = "force-dynamic";

/**
 * Demo mode only: stands in for the result page of the real HIRO, HIPPO or
 * HORSE. The employee checks the result here and stores it; storing moves
 * the task to Completed in Horizon. Styled differently on purpose, because
 * in real life this is another application.
 */
export default async function FakeAiAppPage({ params }: { params: Promise<{ app: string; externalId: string }> }) {
  if (!isDemoMode()) notFound();
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { app: slug, externalId } = await params;
  const appName = AI_APPS.find((a) => a.toLowerCase() === slug.toLowerCase());
  if (!appName) notFound();
  const info = DEMO_APP_INFO[appName];

  const task = await db.task.findFirst({
    where: { externalId: decodeURIComponent(externalId), app: { name: appName } },
    include: { completedBy: { select: { name: true } } },
  });
  const result = task ? visibleResult(task) : null;
  const stored = task?.status === "DONE";

  return (
    <div className="min-h-screen bg-white">
      <header style={{ background: info.color }} className="text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <div>
            <span className="text-lg font-bold tracking-wide">{appName}</span>
            <span className="ml-2 text-sm opacity-85">{info.tagline}</span>
            <span className="ml-2 rounded bg-white/20 px-1.5 py-0.5 text-[11px]">DEMO</span>
          </div>
          <Link href="/" className="rounded-md bg-white/15 px-3 py-1 text-sm hover:bg-white/25">
            ← Back to Horizon
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        {!task ? (
          <p className="text-slate-600">{appName} has no result with this id.</p>
        ) : (
          <>
            <p className="text-sm text-slate-500">Result for</p>
            <h1 className="mb-6 text-2xl font-semibold [overflow-wrap:anywhere]">{task.title}</h1>

            <section className="mb-6 rounded-lg border border-slate-200 p-5">
              <h2 className="mb-2 font-semibold">Task</h2>
              <p className="text-slate-700">{task.description}</p>
            </section>

            <section className="mb-6 rounded-lg border border-slate-200 p-5">
              <h2 className="mb-2 font-semibold">Result</h2>
              {result ? (
                <p className="rounded-md bg-slate-50 px-4 py-3 leading-relaxed">{result}</p>
              ) : (
                <p className="text-slate-500">{appName} is still reading this PDF. The result is not ready yet.</p>
              )}
            </section>

            {stored ? (
              <div className="rounded-lg border border-green-300 bg-green-50 p-5">
                <p className="font-semibold text-green-900">✓ Stored</p>
                <p className="mt-1 text-green-900">
                  {info.storedText} Stored {task.completedAt ? formatDateTime(task.completedAt) : ""}
                  {task.completedBy || task.completedByName ? ` by ${task.completedBy?.name ?? task.completedByName}` : ""}.
                </p>
                <p className="mt-1 text-sm text-green-800">The task has moved to Completed in Horizon.</p>
              </div>
            ) : (
              result && (
                <form action={storeDemoTask.bind(null, appName, task.externalId)}>
                  <button
                    style={{ background: info.color }}
                    className="rounded-md px-5 py-2.5 font-semibold text-white hover:opacity-90"
                  >
                    {info.storeLabel}
                  </button>
                  <p className="mt-2 text-sm text-slate-500">Storing the result moves the task to Completed in Horizon.</p>
                </form>
              )
            )}
          </>
        )}
      </main>
    </div>
  );
}

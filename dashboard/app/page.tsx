import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { TASK_APPS } from "@/lib/constants";
import { NEEDS_PERSON, PIPELINE, STAGES, ageText, groupByStage, type Stage } from "@/lib/board";
import { loadTasks, toBoardTask, type BoardTask } from "@/lib/boardTasks";
import { parseShortId } from "@/lib/shortId";
import { isDemoMode, mayUseDemoControls } from "@/lib/demoMode";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DemoControls } from "@/components/DemoControls";
import { Header } from "@/components/Header";
import { OpenInAppButton, TaskCard } from "@/components/TaskCard";
import { AppBadge, STAGE_STYLE, ShortId, StageDot, input, panel } from "@/components/ui";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ app?: string; view?: string; q?: string }>;

/** How many completed tasks the Completed tab lists. */
const COMPLETED_LIMIT = 200;

/** Completed by a person: stored results and handled mails (not mails the mail handler routed by itself). */
const BY_A_PERSON = { OR: [{ completedById: { not: null } }, { completedByName: { not: null } }] };

function Column({ stage, tasks, now, demoUser, arrow }: { stage: Stage; tasks: BoardTask[]; now: Date; demoUser: string | null; arrow: boolean }) {
  return (
    <section className="flex min-w-[15rem] flex-1 snap-start flex-col xl:min-w-0">
      <header className="mb-1 flex h-6 items-center gap-2 px-1">
        <StageDot stage={stage} />
        <h2 className="text-sm font-semibold">{STAGES[stage].title}</h2>
        <span className={`rounded-full px-1.5 text-xs font-medium tabular-nums ${tasks.length ? `${STAGE_STYLE[stage].soft} ${STAGE_STYLE[stage].text}` : "text-slate-400"}`}>
          {tasks.length}
        </span>
        {arrow && <span className="ml-auto text-slate-300 dark:text-slate-600" aria-hidden>›</span>}
      </header>
      <p className="mb-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">{STAGES[stage].hint}</p>
      <div className="flex-1 space-y-2 rounded-xl bg-slate-100/70 p-2 dark:bg-white/[0.03]">
        {tasks.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-600">Empty</p>
        ) : (
          tasks.map((t) => <TaskCard key={t.id} task={t} now={now} demoUser={demoUser} />)
        )}
      </div>
    </section>
  );
}

export default async function BoardPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const params = await searchParams;
  const appFilter = TASK_APPS.find((a) => a === params.app);
  const completedTab = params.view === "completed";
  const now = new Date();
  const demo = isDemoMode();
  const controls = mayUseDemoControls(session.user.role);
  const demoUser = demo ? (session.user.email ?? null) : null;
  const query = (params.q ?? "").trim();

  // An exact task id ("by6f" or "#by6f") opens that task.
  const shortId = query ? parseShortId(query) : null;
  if (shortId) {
    const hit = await db.task.findUnique({ where: { shortId }, select: { id: true } });
    if (hit) redirect(`/tasks/${hit.id}`);
  }
  // Anything else filters the board by id or title.
  const search = query
    ? {
        OR: [
          { shortId: { contains: query.replace(/^#/, "").toLowerCase() } },
          { title: { contains: query, mode: "insensitive" as const } }, // upper or lower case: both match
        ],
      }
    : {};
  const appWhere = { ...(appFilter ? { app: { name: appFilter } } : {}), ...search };

  const [openRows, doneRows, doneTotal] = await Promise.all([
    loadTasks({ status: { not: "DONE" }, ...appWhere }, { createdAt: "asc" }),
    completedTab ? loadTasks({ status: "DONE", ...BY_A_PERSON, ...appWhere }, { completedAt: "desc" }, COMPLETED_LIMIT) : [],
    db.task.count({ where: { status: "DONE", ...BY_A_PERSON, ...appWhere } }),
  ]);
  const columns = groupByStage(openRows.map((t) => toBoardTask(t, now)), now);
  const done = doneRows.map((t) => toBoardTask(t, now));
  const needsPerson = columns.failure.length + columns.overdue.length + columns.ready.length;

  const href = (next: { app?: string | null; view?: string | null; q?: string | null }) => {
    const q = new URLSearchParams();
    const app = next.app === undefined ? appFilter : next.app;
    const view = next.view === undefined ? (completedTab ? "completed" : null) : next.view;
    const text = next.q === undefined ? query : next.q;
    if (app) q.set("app", app);
    if (view) q.set("view", view);
    if (text) q.set("q", text);
    const s = q.toString();
    return s ? `/?${s}` : "/";
  };

  const tab = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${
      active
        ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
        : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
    }`;
  const chip = (active: boolean) =>
    `rounded-full px-2.5 py-1 text-xs font-medium ${
      active
        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
        : "text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
    }`;
  const counter = (stage: Stage, n: number) => (
    <span key={stage} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 ${n ? STAGE_STYLE[stage].soft : "bg-slate-100 dark:bg-slate-900"}`}>
      <StageDot stage={stage} />
      <span className="text-xs text-slate-600 dark:text-slate-300">{STAGES[stage].title}</span>
      <strong className={`text-sm tabular-nums ${n ? STAGE_STYLE[stage].text : "text-slate-400"}`}>{n}</strong>
    </span>
  );

  return (
    <>
      {!controls && <AutoRefresh seconds={10} />}
      <Header name={session.user.name ?? session.user.email ?? ""} isAdmin={session.user.role === "ADMIN"} demo={demo} />
      <main className="mx-auto max-w-[1700px] px-4 py-5">
        {controls && <DemoControls />}

        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{completedTab ? "Completed" : "Board"}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {query ? `Showing tasks matching “${query}”. ` : ""}
              {completedTab
                ? "Results stored by an employee, and mails a person routed or dismissed."
                : needsPerson
                  ? `${needsPerson} task${needsPerson === 1 ? "" : "s"} waiting for a person`
                  : "Nothing waiting for a person"}
            </p>
          </div>
          {!completedTab && (
            <div className="flex flex-wrap gap-2">{(["ready", ...NEEDS_PERSON] as Stage[]).map((s) => counter(s, columns[s].length))}</div>
          )}
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900">
            <Link href={href({ view: null })} className={tab(!completedTab)}>
              Board
            </Link>
            <Link href={href({ view: "completed" })} className={tab(completedTab)}>
              Completed <span className="text-slate-400 tabular-nums">{doneTotal}</span>
            </Link>
          </div>
          <form action="/" className="flex min-w-[14rem] flex-1 items-center gap-2 sm:max-w-sm">
            {appFilter && <input type="hidden" name="app" value={appFilter} />}
            {completedTab && <input type="hidden" name="view" value="completed" />}
            <input
              name="q"
              defaultValue={query}
              placeholder="Find a task: id (by6f) or file name"
              aria-label="Find a task by id or file name"
              className={`${input} !py-1.5`}
            />
            {query && (
              <Link href={href({ q: null })} className="text-xs whitespace-nowrap text-slate-500 hover:text-slate-900 dark:hover:text-white">
                Clear
              </Link>
            )}
          </form>
          <div className="flex flex-wrap items-center gap-1">
            <Link href={href({ app: null })} className={chip(!appFilter)}>
              All
            </Link>
            {TASK_APPS.map((a) => (
              <Link key={a} href={href({ app: a })} className={chip(appFilter === a)}>
                {a}
              </Link>
            ))}
          </div>
        </div>

        {completedTab ? (
          <section className={panel}>
            {done.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No completed tasks yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {done.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <AppBadge name={t.appName} />
                    <ShortId id={t.shortId} />
                    <Link href={`/tasks/${t.id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                      {t.title}
                    </Link>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{ageText(t, now)}</span>
                    <OpenInAppButton task={t} demoUser={demoUser} />
                  </li>
                ))}
              </ul>
            )}
            {doneTotal > done.length && (
              <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
                Showing the latest {done.length} of {doneTotal}.
              </p>
            )}
          </section>
        ) : (
          <div className="flex snap-x gap-3 overflow-x-auto pb-4">
            {PIPELINE.map((stage, i) => (
              <Column key={stage} stage={stage} tasks={columns[stage]} now={now} demoUser={demoUser} arrow={i < PIPELINE.length - 1} />
            ))}
            <div className="mx-1 w-px shrink-0 self-stretch bg-slate-200 dark:bg-slate-800" aria-hidden />
            {NEEDS_PERSON.map((stage) => (
              <Column key={stage} stage={stage} tasks={columns[stage]} now={now} demoUser={demoUser} arrow={false} />
            ))}
          </div>
        )}
      </main>
    </>
  );
}

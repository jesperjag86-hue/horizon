"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { button } from "./ui";
import {
  demoPulse,
  fastForwardDemoDay,
  newDemoTask,
  resetDemoBoard,
  setDemoPaused,
  type DemoPulse,
} from "@/app/demo/actions";

/**
 * Demo mode only: the yellow "Demo controls" bar. The tasks themselves come
 * from the real AI apps (in their demo mode) through Horizon's API; these
 * controls pass pause, new task and reset on to them. Every few seconds the
 * board refreshes and new events pop up at the bottom.
 */
export function DemoControls() {
  const router = useRouter();
  const [pulse, setPulse] = useState<DemoPulse | null>(null);
  const [paused, setPaused] = useState(false);
  const [pending, startTransition] = useTransition();
  const [toast, setToast] = useState({ text: "", visible: false });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const since = useRef<string | null>(null);

  const showToast = (text: string) => {
    setToast({ text, visible: true });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, visible: false })), 3000);
  };

  useEffect(() => {
    let alive = true;
    let busy = false;
    const beat = async () => {
      if (busy) return;
      busy = true;
      try {
        const p = await demoPulse(since.current);
        if (!alive) return;
        since.current = p.now;
        setPulse(p);
        setPaused(p.paused);
        if (p.events.length) showToast(p.events[p.events.length - 1]);
        router.refresh();
      } catch {
        // e.g. signed out in another tab; the next page load sorts it out
      } finally {
        busy = false;
      }
    };
    beat();
    const id = setInterval(beat, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [router]);

  const run = (fn: () => Promise<unknown>) =>
    startTransition(async () => {
      await fn();
      router.refresh();
    });

  const btn = `${button} !px-2.5 !text-xs`;
  const anyUp = pulse?.apps.some((a) => a.ok) ?? false;
  // A demo mail handler (MAIL in DEMO_AI_APPS) makes new mails; the real mail router reads a real mailbox.
  const demoMail = pulse?.apps.some((a) => a.app === "MAIL") ?? false;

  return (
    <>
      <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm dark:border-amber-900/60 dark:bg-amber-950/30">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-1 text-xs font-semibold tracking-wide text-amber-800 uppercase dark:text-amber-300">Demo</strong>
          <button
            className={btn}
            disabled={pending || !anyUp}
            onClick={() => run(async () => setPaused(await setDemoPaused(!paused)))}
          >
            {paused ? "Resume" : "Pause"}
          </button>
          {demoMail && (
            <button className={btn} disabled={pending || !anyUp} onClick={() => run(async () => showToast(await newDemoTask()))}>
              New task now
            </button>
          )}
          <button
            className={btn}
            disabled={pending}
            onClick={() =>
              run(async () => {
                await fastForwardDemoDay();
                showToast("Moved the clock forward 1 day");
              })
            }
          >
            Fast-forward 1 day
          </button>
          <button
            className={btn}
            disabled={pending}
            onClick={() => {
              const what = demoMail ? "ALL tasks and mails, and the starting mails arrive again" : "ALL tasks in Horizon and the AI apps";
              if (!confirm(`Reset the demo? This deletes ${what}.`)) return;
              run(async () => showToast(await resetDemoBoard()));
            }}
          >
            Reset demo
          </button>
          {pulse && (
            <span className="ml-auto flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              AI apps:
              {pulse.configured ? (
                pulse.apps.map((a) => (
                  <span key={a.app} title={a.error ?? (a.paused ? "paused" : "running")} className="flex items-center gap-1">
                    <span className={`h-2 w-2 rounded-full ${a.ok ? (a.paused ? "bg-amber-500" : "bg-green-500") : "bg-red-500"}`} />
                    {a.app}
                    {!a.ok && <span className="text-red-700 dark:text-red-400">({a.error})</span>}
                  </span>
                ))
              ) : null}
              {pulse.configured && pulse.mailboxUrl ? (
                <a
                  href={pulse.mailboxUrl.replace(/\/$/, "") + "/"}
                  target="_blank"
                  rel="noreferrer"
                  className={`${btn} ml-1`}
                >
                  Mailbox ↗
                </a>
              ) : pulse.configured ? null : (
                <span className="text-red-700">none configured (set DEMO_AI_APPS)</span>
              )}
            </span>
          )}
        </div>
      </div>
      <div
        role="status"
        className={`pointer-events-none fixed bottom-4 left-1/2 z-50 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm text-white shadow-lg transition-opacity duration-300 dark:bg-white dark:text-slate-900 ${
          toast.visible ? "opacity-100" : "opacity-0"
        }`}
      >
        {toast.text}
      </div>
    </>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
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

  const btn = "rounded-md border border-slate-300 bg-white px-3 py-1 text-sm hover:bg-slate-50 disabled:opacity-60";
  const anyUp = pulse?.apps.some((a) => a.ok) ?? false;

  return (
    <>
      <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-1">Demo controls:</strong>
          <button
            className={btn}
            disabled={pending || !anyUp}
            onClick={() => run(async () => setPaused(await setDemoPaused(!paused)))}
          >
            {paused ? "Resume AI apps" : "Pause AI apps"}
          </button>
          <button className={btn} disabled={pending || !anyUp} onClick={() => run(async () => showToast(await newDemoTask()))}>
            New task now
          </button>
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
              if (!confirm("Reset the demo? This deletes ALL tasks, and the AI apps start their sample tasks again.")) return;
              run(async () => showToast(await resetDemoBoard()));
            }}
          >
            Reset demo
          </button>
          {pulse && (
            <span className="ml-auto flex flex-wrap items-center gap-2 text-xs text-slate-600">
              AI apps:
              {pulse.configured ? (
                pulse.apps.map((a) => (
                  <span key={a.app} title={a.error ?? (a.paused ? "paused" : "running")} className="flex items-center gap-1">
                    <span className={`h-2 w-2 rounded-full ${a.ok ? (a.paused ? "bg-amber-500" : "bg-green-500") : "bg-red-500"}`} />
                    {a.app}
                    {!a.ok && <span className="text-red-700">({a.error})</span>}
                  </span>
                ))
              ) : null}
              {pulse.configured && pulse.apps.some((a) => a.app === "MAIL" && a.url) ? (
                <a
                  href={pulse.apps.find((a) => a.app === "MAIL")!.url + "/"}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-slate-800 hover:bg-slate-50"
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
        className={`pointer-events-none fixed bottom-4 left-1/2 z-50 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg bg-slate-900 px-3.5 py-2 text-sm text-white transition-opacity duration-300 ${
          toast.visible ? "opacity-100" : "opacity-0"
        }`}
      >
        {toast.text}
      </div>
    </>
  );
}

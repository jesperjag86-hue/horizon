"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  fastForwardDemoDay,
  newDemoTask,
  resetDemoBoard,
  tickDemo,
  togglePauseDemo,
} from "@/app/demo/actions";

/**
 * Demo mode only: the yellow "Demo controls" bar, plus the heartbeat that
 * lets the fake AI apps work every second and refreshes the page.
 * React updates only what changed, so the board does not blink.
 */
export function DemoControls({ paused: pausedFromServer }: { paused: boolean }) {
  const router = useRouter();
  const [paused, setPaused] = useState(pausedFromServer);
  const [pending, startTransition] = useTransition();
  const [toast, setToast] = useState({ text: "", visible: false });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => setPaused(pausedFromServer), [pausedFromServer]);

  const showToast = (text: string) => {
    setToast({ text, visible: true });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, visible: false })), 2500);
  };

  // Heartbeat: fake AI apps work, then the page re-renders with fresh data.
  useEffect(() => {
    let alive = true;
    let busy = false;
    const id = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const events = await tickDemo();
        if (!alive) return;
        if (events.length) showToast(events[events.length - 1]);
        router.refresh();
      } catch {
        // e.g. signed out in another tab; the next page load sorts it out
      } finally {
        busy = false;
      }
    }, 1000);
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

  const btn =
    "rounded-md border border-slate-300 bg-white px-3 py-1 text-sm hover:bg-slate-50 disabled:opacity-60";

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
        <strong className="mr-1">Demo controls:</strong>
        <button className={btn} disabled={pending} onClick={() => run(async () => setPaused(await togglePauseDemo()))}>
          {paused ? "Resume AI apps" : "Pause AI apps"}
        </button>
        <button className={btn} disabled={pending} onClick={() => run(async () => showToast(await newDemoTask()))}>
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
            if (!confirm("Reset the demo? This deletes ALL tasks and restores the starting demo tasks.")) return;
            run(resetDemoBoard);
          }}
        >
          Reset demo
        </button>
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

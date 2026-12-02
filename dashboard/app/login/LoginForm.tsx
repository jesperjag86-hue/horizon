"use client";

import { useActionState, useState, useTransition } from "react";
import { login } from "../actions";
import { demoLogin } from "../demo/actions";
import { input as inputBase, Logo, panel, primaryButton } from "@/components/ui";

type DemoAccount = { email: string; name: string };

const input = `mt-1 ${inputBase}`;

export function LoginForm({ demoAccounts, demoPassword }: { demoAccounts: DemoAccount[]; demoPassword: string | null }) {
  const [error, formAction, pending] = useActionState(login, undefined);
  const [demoError, setDemoError] = useState<string>();
  const [demoPending, startDemo] = useTransition();
  const demo = demoAccounts.length > 0;
  const [first, ...others] = demoAccounts;

  const loginAsDemo = (email: string) =>
    startDemo(async () => {
      setDemoError(await demoLogin(email));
    });

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-sky-50 via-slate-50 to-indigo-50 px-4 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/40">
      <div className={`${panel} w-full max-w-sm p-8`}>
        <form action={formAction} className="space-y-4">
          <div>
            <h1 className="mb-2"><Logo /></h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Sign in to follow your mail and AI tasks</p>
          </div>
          <label className="block">
            <span className="text-sm font-medium">Email</span>
            <input name="email" type="email" required autoComplete="email" defaultValue={first?.email} className={input} />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Password</span>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              defaultValue={demoPassword ?? undefined}
              className={input}
            />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button
            disabled={pending}
            className={`${primaryButton} w-full py-2`}
          >
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>

        {demo && (
          <>
            <div className="my-4 flex items-center gap-2.5 text-sm text-slate-400 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200 dark:before:bg-slate-800 dark:after:bg-slate-800">
              or
            </div>
            <button
              type="button"
              disabled={demoPending}
              onClick={() => loginAsDemo(first.email)}
              className="w-full rounded-md border border-emerald-300 bg-emerald-50 p-2.5 font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
            >
              Log in as demo user
              <small className="mt-0.5 block text-xs font-normal text-emerald-800 dark:text-emerald-300">{first.name} · no password needed</small>
            </button>
            <p className="mt-2.5 text-center text-sm text-slate-500 dark:text-slate-400">
              Or log in as{" "}
              {others.map((u, i) => (
                <span key={u.email}>
                  {i > 0 && " · "}
                  <button
                    type="button"
                    disabled={demoPending}
                    onClick={() => loginAsDemo(u.email)}
                    className="text-slate-900 underline hover:text-slate-600 dark:text-white dark:hover:text-slate-300"
                  >
                    {u.name}
                  </button>
                </span>
              ))}
            </p>
            {demoError && <p className="mt-2 text-center text-sm text-red-600">{demoError}</p>}
            <div className="mt-4 rounded-md bg-slate-100 px-3 py-2.5 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              <strong>Demo accounts</strong> (password <code>{demoPassword}</code>):
              <br />
              {demoAccounts.map((u) => u.email).join(" · ")}
            </div>
          </>
        )}
      </div>
    </main>
  );
}

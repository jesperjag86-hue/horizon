"use client";

import { useActionState, useState, useTransition } from "react";
import { login } from "../actions";
import { demoLogin } from "../demo/actions";

type DemoAccount = { email: string; name: string };

const input = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-slate-500";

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
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <form action={formAction} className="space-y-4">
          <div>
            <h1 className="text-2xl font-semibold">Horizon</h1>
            <p className="text-sm text-slate-500">Sign in to see your AI tasks</p>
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
            className="w-full rounded-md bg-slate-900 py-2 font-medium text-white hover:bg-slate-700 disabled:opacity-60"
          >
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>

        {demo && (
          <>
            <div className="my-4 flex items-center gap-2.5 text-sm text-slate-400 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">
              or
            </div>
            <button
              type="button"
              disabled={demoPending}
              onClick={() => loginAsDemo(first.email)}
              className="w-full rounded-md border border-green-300 bg-green-50 p-2.5 font-semibold text-green-900 hover:bg-green-100 disabled:opacity-60"
            >
              Log in as demo user
              <small className="mt-0.5 block text-xs font-normal text-green-800">{first.name} · no password needed</small>
            </button>
            <p className="mt-2.5 text-center text-sm text-slate-500">
              Or log in as{" "}
              {others.map((u, i) => (
                <span key={u.email}>
                  {i > 0 && " · "}
                  <button
                    type="button"
                    disabled={demoPending}
                    onClick={() => loginAsDemo(u.email)}
                    className="text-slate-900 underline hover:text-slate-600"
                  >
                    {u.name}
                  </button>
                </span>
              ))}
            </p>
            {demoError && <p className="mt-2 text-center text-sm text-red-600">{demoError}</p>}
            <div className="mt-4 rounded-md bg-slate-100 px-3 py-2.5 text-xs text-slate-500">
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

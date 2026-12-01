"use client";

import { useActionState } from "react";
import { createUser, regenerateApiKey, type FormState } from "./actions";

const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500";

export function CreateUserForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createUser, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <input name="name" placeholder="Name" required className={input} />
      <input name="email" type="email" placeholder="Email" required className={input} />
      <input name="password" type="password" placeholder="Password (min 8 chars)" required minLength={8} className={input} />
      <select name="role" className={input} defaultValue="EMPLOYEE">
        <option value="EMPLOYEE">Employee</option>
        <option value="ADMIN">Admin</option>
      </select>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button disabled={pending} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60">
          Create user
        </button>
        {state.error && <span className="text-sm text-red-600">{state.error}</span>}
        {state.ok && <span className="text-sm text-green-700">{state.ok}</span>}
      </div>
    </form>
  );
}

export function RegenerateKeyForm({ appId, appName }: { appId: string; appName: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(regenerateApiKey, {});
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(`Regenerate the key for ${appName}? The old key stops working immediately.`)) e.preventDefault();
      }}
      className="space-y-2"
    >
      <input type="hidden" name="appId" value={appId} />
      <button disabled={pending} className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50 disabled:opacity-60">
        Regenerate API key
      </button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.apiKey && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="mb-1 font-medium">New key for {state.apiKey.app}. Copy it now; it will not be shown again:</p>
          <code className="block break-all select-all">{state.apiKey.key}</code>
        </div>
      )}
    </form>
  );
}

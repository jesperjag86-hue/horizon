import Link from "next/link";
import { logout } from "@/app/actions";

export function Header({ name, isAdmin, demo = false }: { name: string; isAdmin: boolean; demo?: boolean }) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <Link href="/" className="text-lg font-semibold">
          Horizon
          {demo && (
            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[11px] font-medium text-amber-800">
              DEMO
            </span>
          )}
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          {isAdmin && (
            <Link href="/admin" className="text-slate-600 hover:text-slate-900">
              Admin
            </Link>
          )}
          <span className="hidden text-slate-500 sm:inline">{name}</span>
          <form action={logout}>
            <button className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-50">Sign out</button>
          </form>
        </nav>
      </div>
    </header>
  );
}

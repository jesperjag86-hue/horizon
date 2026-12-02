import Link from "next/link";
import { logout } from "@/app/actions";
import { button, Logo } from "./ui";

function initials(name: string) {
  return name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function Header({ name, isAdmin, demo = false }: { name: string; isAdmin: boolean; demo?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
      <div className="mx-auto flex max-w-[1700px] items-center justify-between gap-4 px-4 py-2.5">
        <Link href="/" className="flex items-center gap-2">
          <Logo />
          {demo && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
              DEMO
            </span>
          )}
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          {isAdmin && (
            <Link href="/admin" className="text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
              Admin
            </Link>
          )}
          <span className="hidden items-center gap-2 sm:flex">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {initials(name)}
            </span>
            <span className="text-slate-600 dark:text-slate-300">{name}</span>
          </span>
          <form action={logout}>
            <button className={button}>Sign out</button>
          </form>
        </nav>
      </div>
    </header>
  );
}

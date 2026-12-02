import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { Header } from "@/components/Header";
import { CreateUserForm, RegenerateKeyForm } from "./AdminForms";
import { setUserActive } from "./actions";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") redirect("/");

  const [users, apps] = await Promise.all([
    db.user.findMany({ orderBy: { createdAt: "asc" } }),
    db.aiApp.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { tasks: { where: { status: { not: "DONE" } } } } } },
    }),
  ]);

  return (
    <>
      <Header name={session.user.name ?? ""} isAdmin />
      <main className="mx-auto max-w-5xl space-y-8 px-4 py-6">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-lg font-semibold">AI applications</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {apps.map((app) => (
              <div key={app.id} className="rounded-lg border border-slate-200 p-4">
                <p className="font-semibold">{app.name}</p>
                <p className="mb-3 text-sm text-slate-500">{app._count.tasks} open tasks</p>
                <RegenerateKeyForm appId={app.id} appName={app.name} />
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-lg font-semibold">Add employee</h2>
          <CreateUserForm />
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-lg font-semibold">Employees</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Name</th>
                  <th className="py-2 pr-4 font-medium">Email</th>
                  <th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-t border-slate-100">
                    <td className="py-2 pr-4">{u.name}</td>
                    <td className="py-2 pr-4">{u.email}</td>
                    <td className="py-2 pr-4">{u.role}</td>
                    <td className="py-2 pr-4">{u.active ? "Active" : "Deactivated"}</td>
                    <td className="py-2 text-right">
                      {u.id !== session.user.id && (
                        <form action={setUserActive.bind(null, u.id, !u.active)}>
                          <button className="rounded-md border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50">
                            {u.active ? "Deactivate" : "Activate"}
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}

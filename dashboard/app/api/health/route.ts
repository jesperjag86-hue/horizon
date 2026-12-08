import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Health check for Docker: the server is up and the database answers. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false, error: "database not reachable" }, { status: 503 });
  }
}

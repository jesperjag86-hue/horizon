import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { parseShortId } from "@/lib/shortId";

export const dynamic = "force-dynamic";

/** Short link to a task: /t/by6f. An unknown id falls back to a search for it. */
export default async function ShortLink({ params }: { params: Promise<{ shortId: string }> }) {
  const { shortId } = await params;
  const id = parseShortId(decodeURIComponent(shortId));
  const task = id ? await db.task.findUnique({ where: { shortId: id }, select: { id: true } }) : null;
  redirect(task ? `/tasks/${task.id}` : `/?q=${encodeURIComponent(shortId)}`);
}

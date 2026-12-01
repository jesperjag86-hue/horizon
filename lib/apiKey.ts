import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";

export function generateApiKey(appName: string): string {
  return `hz_${appName.toLowerCase()}_${randomBytes(24).toString("base64url")}`;
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Returns the AI app that owns the Bearer key on the request, or null. */
export async function appFromRequest(req: Request) {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return db.aiApp.findUnique({ where: { apiKeyHash: hashApiKey(match[1].trim()) } });
}

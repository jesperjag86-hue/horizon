import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  // Protect every page except the AI-app API, auth endpoints, the health check and static assets.
  matcher: ["/((?!api/v1|api/auth|api/health|_next/static|_next/image|favicon.ico).*)"],
};

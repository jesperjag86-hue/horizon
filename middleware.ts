import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  // Protect every page except the AI-app API, auth endpoints and static assets.
  matcher: ["/((?!api/v1|api/auth|_next/static|_next/image|favicon.ico).*)"],
};

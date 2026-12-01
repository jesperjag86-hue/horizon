import type { NextAuthConfig } from "next-auth";

// Edge-safe config (no database access), shared by middleware and auth.ts.
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      const loggedIn = !!auth?.user;
      if (pathname.startsWith("/login")) {
        return loggedIn ? Response.redirect(new URL("/", request.nextUrl)) : true;
      }
      if (pathname.startsWith("/admin")) {
        return loggedIn && auth?.user?.role === "ADMIN";
      }
      return loggedIn;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id as string;
      session.user.role = token.role as string;
      return session;
    },
  },
} satisfies NextAuthConfig;

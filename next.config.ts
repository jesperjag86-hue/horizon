import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A second copy of Horizon (tests, recordings) can use its own build folder,
  // so it never interferes with a running `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Production image: a self-contained server (node server.js), no npm needed at runtime.
  output: "standalone",
};

export default nextConfig;

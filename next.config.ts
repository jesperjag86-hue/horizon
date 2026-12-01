import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A second copy of Horizon (tests, recordings) can use its own build folder,
  // so it never interferes with a running `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;

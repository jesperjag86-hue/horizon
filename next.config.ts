import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Production image: a self-contained server (node server.js), no npm needed at runtime.
  output: "standalone",
};

export default nextConfig;

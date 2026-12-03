import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Self-contained server output (web/.next/standalone) for the VPS image; see Dockerfile.web.
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, ".."),
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@talentify/shared"],
  // The browser talks to the agent through this origin (on the VPS: AGENT_ORIGIN=http://talentify-agent:8787).
  async rewrites() {
    return [{ source: "/agent/:path*", destination: `${process.env.AGENT_ORIGIN ?? "http://localhost:8787"}/:path*` }];
  },
  turbopack: {
    root: path.join(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

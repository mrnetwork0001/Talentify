import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@talentify/shared"],
  // The browser talks to the agent through this origin: one public URL for both (Vercel → Railway in production).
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

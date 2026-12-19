import type { NextConfig } from "next";
import path from "node:path";

// Pin the project root to this folder. Without it, a stray package-lock.json
// in a parent folder (like your home folder) makes Next.js treat that whole
// folder as the project and scan it, which triggers macOS prompts for
// OneDrive, Contacts, Music and so on.
const ROOT = path.resolve(__dirname);

const nextConfig: NextConfig = {
  outputFileTracingRoot: ROOT,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: ROOT,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

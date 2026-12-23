import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: { unoptimized: true },
  // Next's standalone copy ships only NFT-referenced files, which omits
  // semver's preload.js; the deploy's dependency tracer needs it present.
  outputFileTracingIncludes: {
    "*": ["./node_modules/sharp/node_modules/semver/preload.js"],
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    agentUpgrade: "security",
  },
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    const backendUrl = (
      process.env.BACKEND_INTERNAL_URL || "http://localhost:4000"
    ).replace(/\/+$/, "");
    return [
      {
        source: "/api/:path*",
        destination: `${backendUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;

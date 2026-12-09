import type { NextConfig } from "next";

// Vercel sets these at build time. Inlined into the client so an open page knows
// which deployment it came from (see src/app/_components/DeploymentWatcher.tsx).
const deploymentId = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  env: { NEXT_PUBLIC_DEPLOYMENT_ID: deploymentId },
  // Cover uploads go through a Server Action. Vercel caps request bodies at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // The Whimsy Shop moved out of Project Studio to its own app.
  async redirects() {
    return [
      { source: "/projects/shop", destination: "/shop", permanent: true },
      { source: "/projects/shop/:path*", destination: "/shop/:path*", permanent: true },
    ];
  },
};

export default nextConfig;

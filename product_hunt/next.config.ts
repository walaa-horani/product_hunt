import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Allow Next's image optimizer to fetch from Convex managed storage.
    // `getUrl()` returns signed URLs at `<deployment>.convex.cloud`.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.convex.cloud",
      },
    ],
  },
};

export default nextConfig;

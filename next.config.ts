import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // `npm run update` builds a new version here first (scripts/update.mjs), so the
  // running app's own build is replaced only by a version that builds.
  distDir: process.env.CLOUD_WINE_BUILD_DIR?.trim() || ".next",
};

export default nextConfig;

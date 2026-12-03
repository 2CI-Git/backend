import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen here reads live data for a signed-in admin, so nothing is
  // prerendered or cached between requests.
  cacheComponents: false,
  poweredByHeader: false,
};

export default nextConfig;

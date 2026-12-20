import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen here reads live data for a signed-in admin, so nothing is
  // prerendered or cached between requests.
  cacheComponents: false,
  poweredByHeader: false,

  // Old addresses from before the portal was reorganized (20 Dec 2026), so
  // bookmarks and links in old emails still land in the right place.
  async redirects() {
    return [
      { source: "/activity", destination: "/members/activity", permanent: false },
      { source: "/announcements", destination: "/posts?view=sent", permanent: false },
      { source: "/announcements/:id", destination: "/posts/:id", permanent: false },
      { source: "/cohorts", destination: "/settings/cohorts", permanent: false },
      { source: "/labels", destination: "/settings/labels", permanent: false },
      { source: "/referrals", destination: "/insights/referrals", permanent: false },
    ];
  },
};

export default nextConfig;

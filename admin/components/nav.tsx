"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ICONS: Record<string, React.ReactNode> = {
  overview: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  activity: (
    <>
      <path d="M4 20V10M9 20V4M14 20v-7M19 20v-11" />
    </>
  ),
  members: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.5 3 5.2" />
    </>
  ),
  cohorts: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  labels: (
    <>
      <path d="M3 12V4.5A1.5 1.5 0 0 1 4.5 3H12l9 9-9 9-9-9Z" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  posts: <path d="M4 5h16v11H9l-5 4V5Z" />,
  announcements: (
    <>
      <path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1Z" />
      <path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  events: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M3 10h18M8 3v4M16 3v4" />
      <path d="m8.5 15.2 2.3 2.3 4.7-4.7" />
    </>
  ),
  referrals: (
    <>
      <circle cx="8" cy="8" r="3.5" />
      <path d="M2 20c.7-3.5 3-5.5 6-5.5 1.6 0 3 .5 4 1.5" />
      <path d="M17 13v8M13 17h8" />
    </>
  ),
  feedback: (
    <>
      <path d="M4 4h16v12H8l-4 4V4Z" />
      <path d="M12 7.5v3.5M12 13.5v.01" />
    </>
  ),
};

const ITEMS = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/activity", label: "Activity", icon: "activity" },
  { href: "/members", label: "Members", icon: "members" },
  { href: "/cohorts", label: "Cohorts", icon: "cohorts" },
  { href: "/events", label: "Events", icon: "events" },
  { href: "/labels", label: "Challenges & goals", icon: "labels" },
  { href: "/announcements", label: "Compose", icon: "announcements" },
  { href: "/posts", label: "Posts", icon: "posts" },
  { href: "/referrals", label: "Referrals", icon: "referrals" },
  { href: "/feedback", label: "Feedback", icon: "feedback" },
];

/** `counts` puts a small number beside an item, e.g. new feedback. */
export function Nav({ counts = {} }: { counts?: Record<string, number> }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {ITEMS.map((item) => {
        const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICONS[item.icon]}
            </svg>
            {item.label}
            {(counts[item.href] ?? 0) > 0 && (
              <span className="nav-count" aria-label={`${counts[item.href]} new`}>
                {counts[item.href]}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

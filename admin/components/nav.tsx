"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ICONS: Record<string, React.ReactNode> = {
  home: (
    <>
      <path d="M3.5 10.5 12 3.5l8.5 7" />
      <path d="M5.5 9v10.5a1 1 0 0 0 1 1H10v-6h4v6h3.5a1 1 0 0 0 1-1V9" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </>
  ),
  insights: <path d="M4 20V10M9 20V4M14 20v-7M19 20v-11" />,
  members: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.5 3 5.2" />
    </>
  ),
  posts: <path d="M4 5h16v11H9l-5 4V5Z" />,
  events: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M3 10h18M8 3v4M16 3v4" />
      <path d="m8.5 15.2 2.3 2.3 4.7-4.7" />
    </>
  ),
};

type Item = { href: string; label: string; icon: string; also?: string[] };

/** The five places an admin works, most used first. Settings sits apart, at the bottom. */
const ITEMS: Item[] = [
  { href: "/", label: "Home", icon: "home", also: ["/feedback"] },
  { href: "/members", label: "Members", icon: "members" },
  { href: "/posts", label: "Posts", icon: "posts" },
  { href: "/events", label: "Events", icon: "events" },
  { href: "/insights", label: "Insights", icon: "insights" },
];

const SETTINGS: Item = { href: "/settings", label: "Settings", icon: "settings" };

function isActive(item: Item, path: string) {
  const under = (p: string) => (p === "/" ? path === "/" : path === p || path.startsWith(`${p}/`));
  return under(item.href) || (item.also ?? []).some(under);
}

function NavLink({ item, path, count }: { item: Item; path: string; count?: number }) {
  return (
    <Link href={item.href} aria-current={isActive(item, path) ? "page" : undefined}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {ICONS[item.icon]}
      </svg>
      <span className="nav-label">{item.label}</span>
      {(count ?? 0) > 0 && (
        <span className="nav-count" aria-label={`${count} new`}>
          {count}
        </span>
      )}
    </Link>
  );
}

/** `counts` puts a small number beside an item, e.g. new feedback on Home. */
export function Nav({ counts = {} }: { counts?: Record<string, number> }) {
  const path = usePathname();
  return (
    <>
      <nav className="nav" aria-label="Main">
        {ITEMS.map((item) => (
          <NavLink key={item.href} item={item} path={path} count={counts[item.href]} />
        ))}
      </nav>
      <nav className="nav nav-settings" aria-label="Settings">
        <NavLink item={SETTINGS} path={path} />
      </nav>
    </>
  );
}

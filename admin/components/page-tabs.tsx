import Link from "next/link";

export type Tab = { href: string; label: string; count?: number; key: string };

/**
 * The views inside one section of the portal (Roster and Activity under
 * Members, say). Sits under the page header on every page that has more than
 * one view, so moving between them always looks and works the same way.
 */
export function PageTabs({ tabs, current, label }: { tabs: Tab[]; current: string; label: string }) {
  return (
    <nav className="page-tabs" aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined} scroll={false}>
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className="count">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export const MEMBER_TABS = (counts?: { roster?: number }): Tab[] => [
  { key: "roster", href: "/members", label: "Roster", count: counts?.roster },
  { key: "activity", href: "/members/activity", label: "Activity" },
];

export const INSIGHT_TABS: Tab[] = [
  { key: "engagement", href: "/insights", label: "Engagement" },
  { key: "referrals", href: "/insights/referrals", label: "Referrals" },
];

export const SETTINGS_TABS: Tab[] = [
  { key: "cohorts", href: "/settings/cohorts", label: "Cohorts" },
  { key: "labels", href: "/settings/labels", label: "Challenges & goals" },
  { key: "invites", href: "/settings/invites", label: "Invites" },
  { key: "sample", href: "/settings/sample", label: "Sample network" },
];

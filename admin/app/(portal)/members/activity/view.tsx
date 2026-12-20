import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { WeekStrip } from "@/components/week-strip";
import { formatDate, plural } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/types";
import {
  STATE_HINT,
  STATE_LABEL,
  STATE_ORDER,
  WEEKS_SHOWN,
  WINDOWS,
  type ActivityState,
  type MemberActivity,
  type WindowDays,
} from "@/lib/activity";
import { todayInNewYork } from "@/lib/metrics";
import { SectionHeader } from "@/components/section-header";
import { MEMBER_TABS } from "@/components/page-tabs";
import { MEMBERS_TITLE } from "../shared";

export const SORTS = ["status", "name", "last", "days", "visits", "read", "profiles", "posted", "rsvps"] as const;
export type SortKey = (typeof SORTS)[number];

const WINDOW_LABEL: Record<WindowDays, string> = { 7: "7 days", 28: "28 days", 90: "90 days" };

const posted = (r: MemberActivity) => r.counts.posts + r.counts.replies;

const NUMERIC: Partial<Record<SortKey, (r: MemberActivity) => number>> = {
  days: (r) => r.counts.daysActive,
  visits: (r) => r.counts.visits,
  read: (r) => r.counts.postsOpened,
  profiles: (r) => r.counts.profilesViewed,
  posted,
  rsvps: (r) => r.counts.rsvps,
};

function sortRows(rows: MemberActivity[], sort: SortKey) {
  const byName = (a: MemberActivity, b: MemberActivity) => a.member.name.localeCompare(b.member.name);
  const byLast = (a: MemberActivity, b: MemberActivity) => (b.lastVisit ?? "").localeCompare(a.lastVisit ?? "");
  const num = NUMERIC[sort];
  return [...rows].sort((a, b) => {
    if (sort === "name") return byName(a, b);
    if (sort === "last") return byLast(a, b) || byName(a, b);
    if (num) return num(b) - num(a) || byLast(a, b) || byName(a, b);
    return STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || byLast(a, b) || byName(a, b);
  });
}

export function lastVisitText(day: string | null, today: string) {
  if (!day) return null;
  const ago = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  if (ago < 7) return `${ago} days ago`;
  return formatDate(day, { year: undefined });
}

function Num({ n }: { n: number }) {
  return n ? <span className="num">{n}</span> : <span className="num zero">0</span>;
}

export function ActivityView({
  rows,
  days,
  sort,
  state,
  today = todayInNewYork(),
}: {
  rows: MemberActivity[];
  days: WindowDays;
  sort: SortKey;
  state: string;
  today?: string;
}) {
  const filter = (STATE_ORDER as string[]).includes(state) || state === "all" ? (state as ActivityState | "all") : null;
  const invited = rows.filter((r) => r.state !== "not-invited");
  const counts = Object.fromEntries(STATE_ORDER.map((s) => [s, rows.filter((r) => r.state === s).length])) as Record<
    ActivityState,
    number
  >;
  const shown = sortRows(filter === "all" ? rows : filter ? rows.filter((r) => r.state === filter) : invited, sort);

  const href = (p: { days?: number; sort?: string; state?: string | null }) => {
    const q = new URLSearchParams();
    const d = p.days ?? days;
    const s = p.sort ?? sort;
    const st = p.state === undefined ? filter : p.state;
    if (d !== 28) q.set("days", String(d));
    if (s !== "status") q.set("sort", s);
    if (st) q.set("state", st);
    const qs = q.toString();
    return `/members/activity${qs ? `?${qs}` : ""}`;
  };

  const th = (k: SortKey, children: React.ReactNode, className?: string) => (
    <th key={k} className={className} aria-sort={sort === k ? (k === "name" ? "ascending" : "descending") : undefined}>
      <Link href={href({ sort: k })} className={`sort${sort === k ? " is-on" : ""}`} scroll={false}>
        {children}
      </Link>
    </th>
  );

  return (
    <>
      <SectionHeader
        eyebrow="Members"
        title={MEMBERS_TITLE}
        lede="Everyone you’ve invited, one row each: when they last visited, how often they come back, and what they do there."
        actions={
          <nav className="segmented" aria-label="Time window">
            {WINDOWS.map((w) => (
              <Link key={w} href={href({ days: w })} aria-current={days === w ? "true" : undefined} scroll={false}>
                {WINDOW_LABEL[w]}
              </Link>
            ))}
          </nav>
        }
        tabs={MEMBER_TABS()}
        current="activity"
      />

      <div className="card">
        <div className="toolbar">
          <nav className="segmented" aria-label="Where they are">
            <Link href={href({ state: null })} aria-current={!filter ? "true" : undefined} scroll={false}>
              Invited
              <span className="count">{invited.length}</span>
            </Link>
            {STATE_ORDER.filter((s) => s !== "not-invited").map((s) => (
              <Link key={s} href={href({ state: s })} aria-current={filter === s ? "true" : undefined} title={STATE_HINT[s]} scroll={false}>
                {STATE_LABEL[s]}
                <span className="count">{counts[s]}</span>
              </Link>
            ))}
            <Link href={href({ state: "all" })} aria-current={filter === "all" ? "true" : undefined} title="Everyone on the roster, including people not invited yet" scroll={false}>
              Everyone
              <span className="count">{rows.length}</span>
            </Link>
          </nav>
        </div>

        {shown.length === 0 ? (
          <div className="empty">
            <h3>Nobody here right now</h3>
            <p>{filter && filter !== "all"
                ? `No one is “${STATE_LABEL[filter]}” at the moment.`
                : "Once you invite members, they show up here."}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table activity-table">
              <thead>
                <tr>
                  {th("name", "Member")}
                  {th("status", "Last visit", "hide-sm")}
                  <th className="hide-md">{WEEKS_SHOWN} weeks</th>
                  {th("days", "Days in", "col-num")}
                  {th("visits", "Visits", "col-num hide-sm")}
                  {th("read", "Posts read", "col-num hide-md")}
                  {th("profiles", "Profiles", "col-num hide-md")}
                  {th("posted", "Posted", "col-num hide-sm")}
                  {th("rsvps", "RSVPs", "col-num hide-md")}
                  <th className="col-num hide-sm">Push</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const m = r.member;
                  const sub = [
                    m.cohorts.length ? `Cohort ${m.cohorts.map((c) => c.number).join(", ")}` : null,
                    m.role !== "member" ? ROLE_LABEL[m.role] : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const last = lastVisitText(r.lastVisit, today);
                  return (
                    <tr key={m.id} className="is-link">
                      <td>
                        <div className="who">
                          <Avatar name={m.name} url={m.avatar_url} />
                          <div style={{ minWidth: 0 }}>
                            <Link href={`/members/${m.id}`} className="who-name">
                              {m.name}
                            </Link>
                            <span className="who-sub">{sub || m.title || "\u00a0"}</span>
                            <span className="show-sm who-tags">
                              <span className={`act act-${r.state}`}>{STATE_LABEL[r.state]}</span>
                              {last && <span className="muted small">{last}</span>}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="hide-sm">
                        <span className={`act act-${r.state}`} title={STATE_HINT[r.state]}>
                          {STATE_LABEL[r.state]}
                        </span>
                        <span className="act-when">{last ?? "Never"}</span>
                      </td>
                      <td className="hide-md">
                        <WeekStrip weeks={r.weeks} />
                      </td>
                      <td className="col-num">
                        <Num n={r.counts.daysActive} />
                        <span className="of">/{days}</span>
                      </td>
                      <td className="col-num hide-sm">
                        <Num n={r.counts.visits} />
                      </td>
                      <td className="col-num hide-md">
                        <Num n={r.counts.postsOpened} />
                      </td>
                      <td className="col-num hide-md">
                        <Num n={r.counts.profilesViewed} />
                      </td>
                      <td
                        className="col-num hide-sm"
                        title={`${plural(r.counts.posts, "post")}, ${plural(r.counts.replies, "reply", "replies")}`}
                      >
                        <Num n={posted(r)} />
                      </td>
                      <td className="col-num hide-md">
                        <Num n={r.counts.rsvps} />
                      </td>
                      <td className="col-num hide-sm">
                        {r.pushOn ? (
                          <span className="push-on" title="A phone is registered for notifications">
                            On
                          </span>
                        ) : (
                          <span className="muted" title="No phone registered for notifications">
                            Off
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="muted small footnote">
        Counts cover the last {WINDOW_LABEL[days]}, in Eastern time. A visit means they opened a post or a profile, stayed 30
        seconds, or did anything. Posted counts posts and replies, not announcements. Which posts someone read and whose
        profiles they opened are never recorded, and notification opens are only counted in total. Tracking began 3 Dec 2026.
      </p>
    </>
  );
}

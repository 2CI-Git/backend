import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getCohorts, getRoster } from "@/lib/data";
import { Avatar } from "@/components/avatar";
import { ACCESS_LABEL, ROLE_LABEL, ROLES, type AccessStatus } from "@/lib/types";
import { getActivity, STATE_HINT, STATE_LABEL } from "@/lib/activity";
import { todayInNewYork } from "@/lib/metrics";
import { SectionHeader } from "@/components/section-header";
import { MEMBER_TABS } from "@/components/page-tabs";
import { lastVisitText } from "./activity/view";
import { MEMBERS_TITLE } from "./shared";

export const metadata: Metadata = { title: "Members" };

const STATUSES: (AccessStatus | "all")[] = ["all", "not-invited", "invited", "joined", "deactivated"];

export default async function MembersPage({ searchParams }: PageProps<"/members">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  const status = (STATUSES as string[]).includes(one(params.status)) ? one(params.status) : "all";
  const cohort = one(params.cohort);
  const role = one(params.role);
  const q = one(params.q).trim().toLowerCase();

  const [roster, cohorts] = await Promise.all([getRoster(admin), getCohorts(admin)]);
  const activity = new Map((await getActivity(admin, roster, 28)).map((a) => [a.member.id, a]));
  const today = todayInNewYork();

  const matchesOthers = (r: (typeof roster)[number]) =>
    (!cohort || r.cohortIds.includes(cohort)) &&
    (!role || r.role === role) &&
    (!q || [r.name, r.email, r.company, r.title, r.city].some((v) => v?.toLowerCase().includes(q)));

  const pool = roster.filter(matchesOthers);
  const rows = pool.filter((r) => status === "all" || r.access === status);
  const counts = Object.fromEntries(
    STATUSES.map((s) => [s, s === "all" ? pool.length : pool.filter((r) => r.access === s).length]),
  );

  const linkFor = (s: string) => {
    const p = new URLSearchParams();
    if (s !== "all") p.set("status", s);
    if (cohort) p.set("cohort", cohort);
    if (role) p.set("role", role);
    if (q) p.set("q", q);
    const qs = p.toString();
    return `/members${qs ? `?${qs}` : ""}`;
  };

  return (
    <>
      <SectionHeader
        eyebrow="Members"
        title={MEMBERS_TITLE}
        lede="Everyone in the network, pre-seeded or signed in. Fill in a profile, then send the invite."
        actions={
          <>
            {roster.some((r) => r.access === "not-invited") && (
              <Link href={cohort ? `/members/invite?cohort=${encodeURIComponent(cohort)}` : "/members/invite"} className="btn btn-secondary">
                Invite in bulk
              </Link>
            )}
            <Link href="/members/new" className="btn btn-primary">
              Add a member
            </Link>
          </>
        }
        tabs={MEMBER_TABS()}
        current="roster"
      />

      <div className="card">
        <form className="toolbar" action="/members">
          {status !== "all" && <input type="hidden" name="status" value={status} />}
          <input className="input" type="search" name="q" placeholder="Search name, company, city" defaultValue={q} aria-label="Search members" />
          <select className="select" name="cohort" defaultValue={cohort} aria-label="Cohort">
            <option value="">All cohorts</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                Cohort {c.number} · {c.city ?? c.name}
              </option>
            ))}
          </select>
          <select className="select" name="role" defaultValue={role} aria-label="Role">
            <option value="">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <button className="btn btn-secondary btn-sm">Filter</button>
        </form>

        <div className="toolbar" style={{ paddingTop: 12, paddingBottom: 12 }}>
          <nav className="segmented" aria-label="Access status">
            {STATUSES.map((s) => (
              <Link key={s} href={linkFor(s)} aria-current={status === s ? "true" : undefined}>
                {s === "all" ? "Everyone" : ACCESS_LABEL[s]}
                <span className="count">{counts[s]}</span>
              </Link>
            ))}
          </nav>
        </div>

        {rows.length === 0 ? (
          <div className="empty">
            <h3>No one matches</h3>
            <p>Try clearing the search or picking a different cohort or status.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="hide-sm">Cohort</th>
                  <th className="hide-sm">Role</th>
                  <th className="hide-sm">Access</th>
                  <th className="hide-sm">Last visit</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="is-link">
                    <td>
                      <div className="who">
                        <Avatar name={r.name} url={r.avatar_url} />
                        <div style={{ minWidth: 0 }}>
                          <Link href={`/members/${r.id}`} className="who-name">
                            {r.name}
                          </Link>
                          <span className="who-sub">
                            {[r.title, r.company].filter(Boolean).join(", ") || r.email}
                          </span>
                          <span className="show-sm who-tags">
                            <span className={`badge badge-${r.role}`}>{ROLE_LABEL[r.role]}</span>
                            <span className={`status status-${r.access}`}>{ACCESS_LABEL[r.access]}</span>
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="hide-sm num">
                      {r.cohorts.length ? r.cohorts.map((c) => c.number).join(", ") : <span className="muted">None</span>}
                    </td>
                    <td className="hide-sm">
                      <span className={`badge badge-${r.role}`}>{ROLE_LABEL[r.role]}</span>
                    </td>
                    <td className="hide-sm">
                      <span className={`status status-${r.access}`}>{ACCESS_LABEL[r.access]}</span>
                    </td>
                    <td className="hide-sm">
                      <LastVisit a={activity.get(r.id)} today={today} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function LastVisit({ a, today }: { a: Awaited<ReturnType<typeof getActivity>>[number] | undefined; today: string }) {
  if (!a || a.state === "invited" || a.state === "not-invited" || a.member.access === "deactivated") {
    return <span className="muted small">—</span>;
  }
  return (
    <>
      <span className={`act act-${a.state}`} title={STATE_HINT[a.state]}>
        {STATE_LABEL[a.state]}
      </span>
      <span className="act-when">{lastVisitText(a.lastVisit, today) ?? "Never"}</span>
    </>
  );
}

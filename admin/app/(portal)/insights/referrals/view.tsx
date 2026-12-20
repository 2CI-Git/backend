import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { plural, timeAgo } from "@/lib/format";
import { SectionHeader } from "@/components/section-header";
import { INSIGHT_TABS } from "@/components/page-tabs";
import { INSIGHTS_TITLE } from "../shared";

export type Row = {
  id: string;
  name: string;
  avatar_url: string | null;
  slug: string;
  texts: number;
  emails: number;
  other: number;
  clicks: number;
  lastShared: string | null;
};

export function ReferralsView({ list, sharesMonth, clicksMonth, sharers }: { list: Row[]; sharesMonth: number; clicksMonth: number; sharers: number }) {
  return (
    <>
      <ReferralsHeader />
      <section className="stats stats-3" aria-label="Last 28 days">
        <div className="card stat">
          <p className="stat-label">Invites sent</p>
          <p className="stat-value">{sharesMonth}</p>
          <p className="stat-note">In the last 28 days</p>
        </div>
        <div className="card stat">
          <p className="stat-label">Clicked</p>
          <p className="stat-value">{clicksMonth}</p>
          <p className="stat-note">Visits to the2ci.com from a member&rsquo;s link</p>
        </div>
        <div className="card stat">
          <p className="stat-label">Members sharing</p>
          <p className="stat-value">{sharers}</p>
          <p className="stat-note">Sent at least one invite</p>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>By member</h2>
            <p>
              Each member&rsquo;s link is go.the2ci.com/their-name. Clicks from link previews in Messages, LinkedIn, and the like aren&rsquo;t counted, and
              friends&rsquo; details are never stored.
            </p>
          </div>
        </div>
        {list.length === 0 ? (
          <div className="card empty">
            <h3>No invites yet</h3>
            <p>When a member sends their link from the app, they show up here with how many friends clicked.</p>
          </div>
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table className="table referral-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th className="num">Invites</th>
                    <th className="num">Clicked</th>
                    <th className="hide-sm">Last invite</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => {
                    const shares = r.texts + r.emails + r.other;
                    const how = [r.texts && plural(r.texts, "text"), r.emails && plural(r.emails, "email"), r.other && `${r.other} shared`].filter(Boolean).join(", ");
                    return (
                      <tr key={r.id} className="is-link">
                        <td>
                          <div className="who">
                            <Avatar name={r.name} url={r.avatar_url} />
                            <div style={{ minWidth: 0 }}>
                              <Link href={`/members/${r.id}`} className="who-name">
                                {r.name}
                              </Link>
                              <span className="who-sub"><span className="slug-host">go.the2ci.com</span>/{r.slug}</span>
                            </div>
                          </div>
                        </td>
                        <td className="num">
                          <strong>{shares}</strong>
                          {how && <span className="who-sub">{how}</span>}
                        </td>
                        <td className="num">
                          <strong>{r.clicks}</strong>
                        </td>
                        <td className="hide-sm muted">{r.lastShared ? timeAgo(r.lastShared) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

export function ReferralsHeader() {
  return (
    <SectionHeader
      eyebrow="Insights"
      title={INSIGHTS_TITLE}
      lede="Who’s sending friends to the2ci.com from the app, and how many of those friends click through."
      tabs={INSIGHT_TABS}
      current="referrals"
    />
  );
}

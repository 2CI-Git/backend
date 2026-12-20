import { Fragment } from "react";
import Link from "next/link";
import { WeekStrip } from "@/components/week-strip";
import { formatDate, formatWhen } from "@/lib/format";
import { STATE_HINT, STATE_LABEL, type MemberActivity } from "@/lib/activity";
import { todayInNewYork } from "@/lib/metrics";

function ago(day: string, today: string) {
  const n = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 7) return `${n} days ago`;
  if (n < 14) return "Last week";
  return `${Math.round(n / 7)} weeks ago`;
}

/** A member's last 28 days, for their page in the portal. */
export function ActivityPanel({ a, firstName, today = todayInNewYork() }: { a: MemberActivity; firstName: string; today?: string }) {
  const c = a.counts;
  const activeWeeks = a.weeks.filter((w) => w.days > 0).length;
  const notifications = !a.pushOn ? "Off" : a.delivery === "summary" ? "Daily summary" : "Every post";

  const rows: [string, number][] = [
    ["Posts read", c.postsOpened],
    ["Profiles viewed", c.profilesViewed],
    ["Posts", c.posts],
    ["Replies", c.replies],
    ["Events they said yes to", c.rsvps],
    ["Find-a-time answers", c.pollAnswers],
    ["Referral links shared", c.referralShares],
    ["Feedback sent", c.feedback],
    ["Profile edits", c.profileEdits],
  ];

  return (
    <section className="section member-activity" style={{ marginTop: 0, marginBottom: 40 }}>
      <div className="section-head">
        <div>
          <h2>Activity</h2>
          <p>
            The last 28 days, from what the app records. <Link href="/members/activity">Everyone&rsquo;s activity</Link>
          </p>
        </div>
      </div>

      <div className="stats">
        <div className="card stat">
          <p className="stat-label">Last visit</p>
          <p className="stat-value is-text">{a.lastVisit ? ago(a.lastVisit, today) : "Never"}</p>
          <p className="stat-note">
            <span className={`act act-${a.state}`} title={STATE_HINT[a.state]}>
              {STATE_LABEL[a.state]}
            </span>
          </p>
        </div>
        <div className="card stat">
          <p className="stat-label">Days active</p>
          <p className="stat-value">
            {c.daysActive}
            <small>of 28</small>
          </p>
          <p className="stat-note">{c.visits === 1 ? "1 visit" : `${c.visits} visits`}</p>
        </div>
        <div className="card stat">
          <p className="stat-label">Weeks active</p>
          <p className="stat-value">
            {activeWeeks}
            <small>of {a.weeks.length}</small>
          </p>
          <p className="stat-note">Including this week so far</p>
        </div>
        <div className="card stat">
          <p className="stat-label">Notifications</p>
          <p className="stat-value is-text">{notifications}</p>
          <p className="stat-note">{a.pushOn ? "Phone registered" : "No phone registered"}</p>
        </div>
      </div>

      <div className="activity-detail">
        <div className="card card-pad activity-weeks">
          <h3>Visits by week</h3>
          <WeekStrip weeks={a.weeks} size="lg" />
          <div className="weeks-axis">
            <span>{formatDate(a.weeks[0].weekOf, { year: undefined })}</span>
            <span>This week</span>
          </div>
          <div className="weeks-key" aria-hidden="true">
            <span className="weeks">
              <i data-level="0" />
            </span>
            None
            <span className="weeks" style={{ marginLeft: 10 }}>
              <i data-level="1" />
              <i data-level="2" />
              <i data-level="3" />
            </span>
            1, 2 to 3, 4+ days
          </div>
          {(a.nextOneOnOne || a.lastOneOnOne) && (
            <p className="small" style={{ margin: "20px 0 0" }}>
              {a.nextOneOnOne
                ? `Next 1:1 with you: ${formatWhen(a.nextOneOnOne)}.`
                : `Last 1:1 with you: ${formatDate(a.lastOneOnOne)}.`}
            </p>
          )}
        </div>

        <div className="card card-pad activity-list">
          <h3>What {firstName} did</h3>
          <dl>
            {rows.map(([label, n]) => (
              <Fragment key={label}>
                <dt>{label}</dt>
                <dd>
                  <span className={`num${n ? "" : " zero"}`}>{n}</span>
                </dd>
              </Fragment>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { WauChart } from "@/components/wau-chart";
import { formatDate, formatWhen, plural } from "@/lib/format";
import { SampleReset } from "./sample-reset";
import { DemoGuests, type DemoGuest } from "./demo-guests";
import type { RosterRow } from "@/lib/data";
import { ACTION_LABEL, TRACKED_ACTIONS, type ActionTally, type Metrics } from "@/lib/metrics";
import type { PushStat } from "@/lib/push-stats";

const pct = (n: number, of: number) => (of ? ` (${Math.round((n / of) * 100)}%)` : "");

function weeklyNote(m: Metrics) {
  const { active, baseline, direction } = m.weekly;
  if (active === 0 && baseline === 0) return "No visits recorded yet";
  if (direction === "up") return `Up on the 4-week average of ${baseline}`;
  if (direction === "down") return `Down from the 4-week average of ${baseline}`;
  return `In line with the 4-week average of ${baseline}`;
}

const HABIT_LABEL: Record<number, string> = { 4: "Every week", 3: "3 of 4 weeks", 2: "2 of 4 weeks", 1: "1 of 4 weeks", 0: "No weeks" };

function Tally({ t }: { t: ActionTally }) {
  return (
    <>
      <span className="num">{t.total}</span>
      {t.total > 0 && <span className="tally-who">{plural(t.people, "person", "people")}</span>}
    </>
  );
}

export function Overview({
  firstName,
  roster,
  metrics: m,
  pushes,
  sample,
  guests,
}: {
  firstName: string;
  roster: RosterRow[];
  metrics: Metrics;
  pushes: PushStat[] | null;
  /** null until migration 0021 is applied. */
  sample: { ranAt: string | null; source: string | null } | null;
  /** null until migration 0022 is applied. */
  guests: DemoGuest[] | null;
}) {
  const count = (s: string) => roster.filter((r) => r.access === s).length;

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Overview</p>
          <h1>Good to see you, {firstName}</h1>
          <p className="lede">How the network is showing up, who might need a nudge, and who still needs an invite.</p>
        </div>
      </header>

      {!m.tracking && (
        <p className="notice notice-info" style={{ marginBottom: 24 }}>
          Visit tracking starts once the database update is applied. Until then, only posts, replies, and feedback are
          counted.
        </p>
      )}

      <section className="stats" aria-label="This week">
        <div className="card stat stat-hero">
          <p className="stat-label">Weekly active members</p>
          <p className="stat-value">
            {m.weekly.active}
            <small>
              of {m.eligible}
              {pct(m.weekly.active, m.eligible)}
            </small>
          </p>
          <p className="stat-note">{weeklyNote(m)}</p>
        </div>
        <div className="card stat">
          <p className="stat-label">Monthly active</p>
          <p className="stat-value">
            {m.monthly.active}
            <small>of {m.eligible}</small>
          </p>
          <p className="stat-note">In the last 28 days</p>
        </div>
        <div className="card stat">
          <p className="stat-label">Contributors</p>
          <p className="stat-value">{m.contributors.week}</p>
          <p className="stat-note">
            Posted or replied in 7 days<span className="stat-extra"> · {m.contributors.month} in 28</span>
          </p>
        </div>
        <div className="card stat">
          <p className="stat-label">Visits</p>
          <p className="stat-value">{m.visits.total}</p>
          <p className="stat-note">
            This week
            {m.visits.perActive !== null && <span className="stat-extra"> · {m.visits.perActive} per person</span>}
          </p>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Weekly active members</h2>
            <p>
              Members who made a real visit each week, Monday to Sunday: opened a post or a profile, stayed 30 seconds, or
              did anything. Admins aren&rsquo;t counted, and this week&rsquo;s bar is the week so far.
            </p>
          </div>
        </div>
        <div className="card chart">
          <WauChart trend={m.trend} total={m.eligible} />
        </div>
      </section>

      <section className="section grid-2 overview-pair">
        <div>
          <div className="section-head">
            <div>
              <h2>How regular</h2>
              <p>Weeks active out of the last 4 full weeks, for the {m.eligible} members counted.</p>
            </div>
          </div>
          <div className="card card-pad habit">
            {m.habit.map((h) => (
              <div key={h.weeks} className="habit-row">
                <span className="habit-label">{HABIT_LABEL[h.weeks]}</span>
                <span className="habit-bar" aria-hidden="true">
                  <i className={h.weeks === 4 ? "full" : undefined} style={{ width: `${m.eligible ? (h.people / m.eligible) * 100 : 0}%` }} />
                </span>
                <span className="habit-count">{h.people}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="section-head">
            <div>
              <h2>Drifting away</h2>
              <p>Here in the last 4 weeks, not in the last 2. A note from you goes a long way.</p>
            </div>
          </div>
          <div className="card card-pad drift">
            {m.drifting.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Nobody right now.
              </p>
            ) : (
              <ul className="drift-list">
                {m.drifting.map((p) => (
                  <li key={p.id}>
                    <Link href={`/members/${p.id}`} className="drift-person">
                      <Avatar name={p.name} url={p.avatar_url} />
                      <span className="drift-name">{p.name}</span>
                    </Link>
                    <span className="drift-when">Last here {formatDate(p.lastVisit, { year: undefined })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>What members did</h2>
            <p>Totals for each week, Monday to Sunday, and how many people they came from. Everyone counts here, admins included.</p>
          </div>
        </div>
        <div className="card table-wrap">
          <table className="table actions-table">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col" className="num-col">This week</th>
                <th scope="col" className="num-col">Last week</th>
                <th scope="col" className="num-col hide-sm">4-week average</th>
              </tr>
            </thead>
            <tbody>
              {m.actions.map((a) => {
                const pending = !m.tracking && TRACKED_ACTIONS.includes(a.key);
                return (
                  <tr key={a.key}>
                    <th scope="row">{ACTION_LABEL[a.key]}</th>
                    {pending ? (
                      <>
                        <td className="num-col muted">Not yet</td>
                        <td className="num-col muted">Not yet</td>
                        <td className="num-col muted hide-sm">Not yet</td>
                      </>
                    ) : (
                      <>
                        <td className="num-col">
                          <Tally t={a.thisWeek} />
                        </td>
                        <td className="num-col">
                          <Tally t={a.lastWeek} />
                        </td>
                        <td className="num-col hide-sm">
                          <span className="num">{a.average < 10 ? a.average : Math.round(a.average)}</span>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Pushes</h2>
            <p>Sent and opened in the last 28 days, by type. Counts only: nobody&rsquo;s opens are recorded by name.</p>
          </div>
        </div>
        <div className="card table-wrap">
          {pushes === null ? (
            <p className="muted card-pad" style={{ margin: 0 }}>
              Push counts start once the database update is applied.
            </p>
          ) : pushes.length === 0 ? (
            <p className="muted card-pad" style={{ margin: 0 }}>
              No pushes in the last 28 days yet.
            </p>
          ) : (
            <table className="table actions-table">
              <thead>
                <tr>
                  <th scope="col">Push</th>
                  <th scope="col" className="num-col">Sent</th>
                  <th scope="col" className="num-col">Opened</th>
                  <th scope="col" className="num-col hide-sm">Open rate</th>
                </tr>
              </thead>
              <tbody>
                {pushes.map((p) => (
                  <tr key={p.topic}>
                    <th scope="row">{p.label}</th>
                    <td className="num-col">
                      <span className="num">{p.sent}</span>
                    </td>
                    <td className="num-col">
                      <span className="num">{p.opened}</span>
                    </td>
                    <td className="num-col hide-sm">
                      {p.sent > 0 ? (
                        <span className="num">{Math.round((Math.min(p.opened, p.sent) / p.sent) * 100)}%</span>
                      ) : (
                        <span className="muted">None sent</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>New members</h2>
            <p>Whether onboarding lands, grouped by the week people were invited.</p>
          </div>
        </div>
        <div className="card table-wrap">
          {m.activation.length === 0 ? (
            <p className="muted card-pad" style={{ margin: 0 }}>
              Nobody invited in the last 15 weeks. Groups show up here once invites go out.
            </p>
          ) : (
            <table className="table actions-table">
              <thead>
                <tr>
                  <th scope="col">Invited</th>
                  <th scope="col" className="num-col">
                    <span className="long">Visited in week 1</span>
                    <span className="short">Week 1</span>
                  </th>
                  <th scope="col" className="num-col">
                    <span className="long">Active in week 4</span>
                    <span className="short">Week 4</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {m.activation.map((g) => (
                  <tr key={g.weekOf}>
                    <th scope="row" className="nowrap">
                      Week of {formatDate(g.weekOf, { year: undefined })}
                      <span className="tally-who">{plural(g.invited, "person", "people")}</span>
                    </th>
                    <td className="num-col">
                      <span className="num">{g.firstWeek}</span>
                      <span className="tally-who">of {g.invited}</span>
                    </td>
                    <td className="num-col">
                      {g.weekFour === null ? (
                        <span className="muted">Too soon</span>
                      ) : (
                        <>
                          <span className="num">{g.weekFour}</span>
                          <span className="tally-who">of {g.invited}</span>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Active this week</h2>
            <p>{plural(m.weekly.active, "person", "people")} made a real visit in the last seven days.</p>
          </div>
        </div>
        <div className="card card-pad">
          {m.weekly.people.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Nobody yet this week. Once members start using the app, they&rsquo;ll show up here.
            </p>
          ) : (
            <div className="people">
              {m.weekly.people.map((p) => (
                <Link key={p.id} href={`/members/${p.id}`} className="person-chip">
                  <Avatar name={p.name} url={p.avatar_url} />
                  {p.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Invites</h2>
            <p>Everyone on the roster, by where they are with the app.</p>
          </div>
        </div>
        <div className="stats stats-3">
          <Link href="/members?status=joined" className="card stat" style={{ textDecoration: "none" }}>
            <p className="stat-label">Joined</p>
            <p className="stat-value">{count("joined")}</p>
            <p className="stat-note">Signed in at least once</p>
          </Link>
          <Link href="/members?status=invited" className="card stat" style={{ textDecoration: "none" }}>
            <p className="stat-label">Invited</p>
            <p className="stat-value">{count("invited")}</p>
            <p className="stat-note">Yet to sign in</p>
          </Link>
          <Link href="/members?status=not-invited" className="card stat" style={{ textDecoration: "none" }}>
            <p className="stat-label">Not invited</p>
            <p className="stat-value">{count("not-invited")}</p>
            <p className="stat-note">Ready when you are</p>
          </Link>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Sample network</h2>
            <p>The made-up members that Apple&rsquo;s reviewer and your guests see. Real members never see them, and never see your guests.</p>
          </div>
        </div>
        <div className="card card-pad sample-reset">
          <p className="sample-reset-when">
            {sample === null
              ? "Resets every night at 3 AM ET once the database update is applied."
              : sample.ranAt
                ? `Last reset ${formatWhen(sample.ranAt)}${sample.source === "portal" ? " from here" : ", overnight"}. Resets every night at 3 AM ET.`
                : "Resets every night at 3 AM ET. It hasn’t run yet."}
          </p>
          <SampleReset />
        </div>
        {guests !== null && <DemoGuests guests={guests} />}
      </section>
    </>
  );
}

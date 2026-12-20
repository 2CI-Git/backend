import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { SectionHeader } from "@/components/section-header";
import { formatEventWhen, plural, timeAgo } from "@/lib/format";
import type { Home, Waiting } from "@/lib/home";
import { FeedbackList } from "./feedback/feedback-list";

export const RANGES = ["last", "week", "month"] as const;
export type Range = (typeof RANGES)[number];

const FEEDBACK_SHOWN = 3;

const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", ...opts });

function Faces({ people, max = 5 }: { people: { id: string; name: string; avatar_url: string | null }[]; max?: number }) {
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <span className="faces" title={people.map((p) => p.name).join(", ")}>
      {shown.map((p) => (
        <Avatar key={p.id} name={p.name} url={p.avatar_url} />
      ))}
      {more > 0 && <span className="faces-more">+{more}</span>}
    </span>
  );
}

function WaitingRow({ w }: { w: Waiting }) {
  return (
    <Link href={w.href} className="row waiting-row">
      <span className="waiting-dot" aria-hidden="true" />
      <span className="waiting-text">
        <span className="row-title">{w.title}</span>
        <span className="row-sub">{w.detail}</span>
      </span>
      {w.people && w.people.length > 0 && <Faces people={w.people} />}
      <span className="waiting-go">
        {w.action}
        <span aria-hidden="true"> →</span>
      </span>
    </Link>
  );
}

export function HomeView({
  firstName,
  home,
  range,
  start,
  hasLast,
}: {
  firstName: string;
  home: Home;
  range: Range;
  start: string;
  hasLast: boolean;
}) {
  const { since, waiting, feedback, comingUp } = home;
  const startDay = dayLabel(start, { weekday: "long", month: "short", day: "numeric" });
  const lede =
    range === "last"
      ? `What’s happened since your last visit on ${startDay}, and what’s waiting on you.`
      : `What’s happened in the past ${range === "month" ? "month" : "week"}, and what’s waiting on you.`;
  const sinceTitle = range === "last" ? `Since ${dayLabel(start, { month: "short", day: "numeric" })}` : range === "month" ? "The past month" : "The past week";
  const quiet = since.visitors.length === 0 && since.postCount === 0 && since.replyCount === 0 && since.rsvpCount === 0;
  const firsts = since.visitors.filter((v) => v.first).length;
  const openFeedback = feedback ?? [];
  const nothingWaiting = waiting.length === 0 && openFeedback.length === 0;

  const rangeLink = (r: Range, label: string) => (
    <Link key={r} href={r === (hasLast ? "last" : "week") ? "/" : `/?range=${r}`} aria-current={range === r ? "true" : undefined} scroll={false}>
      {label}
    </Link>
  );

  return (
    <>
      <SectionHeader
        eyebrow="Home"
        title={`Welcome back, ${firstName}`}
        lede={lede}
        actions={
          <nav className="segmented" aria-label="Catch up on">
            {hasLast && rangeLink("last", "Since last visit")}
            {rangeLink("week", "Past week")}
            {rangeLink("month", "Past month")}
          </nav>
        }
      />

      {/* ---- What changed ---- */}
      <section aria-labelledby="since-title">
        <div className="section-head">
          <h2 id="since-title">{sinceTitle}</h2>
        </div>

        {quiet ? (
          <div className="card card-pad home-quiet">
            <p>
              Quiet since then. Nobody has opened the app, posted, or RSVP&rsquo;d. A post from you is often what gets
              people coming back.
            </p>
            <Link href="/posts/new" className="btn btn-secondary btn-sm">
              Write a post
            </Link>
          </div>
        ) : (
          <>
            <div className="stats">
              <div className="card stat stat-hero">
                <p className="stat-label">In the app</p>
                <p className="stat-value">
                  {since.visitors.length}
                  <small>of {since.eligible}</small>
                </p>
                <p className="stat-note">{firsts ? `${firsts} for the first time` : "Opened it at least once"}</p>
              </div>
              <div className="card stat">
                <p className="stat-label">Posts</p>
                <p className="stat-value">{since.postCount}</p>
                <p className="stat-note">{plural(since.replyCount, "reply", "replies")}</p>
              </div>
              <div className="card stat">
                <p className="stat-label">RSVPs</p>
                <p className="stat-value">{since.rsvpCount}</p>
                <p className="stat-note">{since.rsvps.length ? `For ${plural(since.rsvps.length, "event")}` : "None in this stretch"}</p>
              </div>
              <div className="card stat">
                <p className="stat-label">Friends invited</p>
                <p className="stat-value">{since.shares}</p>
                <p className="stat-note">{plural(since.clicks, "click")} to the2ci.com</p>
              </div>
            </div>

            <div className="home-pair">
              <div className="card home-card">
                <div className="home-card-head">
                  <h3>Who&rsquo;s been in</h3>
                  <Link href="/members/activity" className="home-more">
                    Activity →
                  </Link>
                </div>
                {since.visitors.length === 0 ? (
                  <p className="muted home-card-empty">Nobody has opened the app in this stretch.</p>
                ) : (
                  <div className="people home-people">
                    {since.visitors.map((v) => (
                      <Link key={v.id} href={`/members/${v.id}`} className="person-chip">
                        <Avatar name={v.name} url={v.avatar_url} />
                        {v.name}
                        {v.first && <span className="chip-new">First visit</span>}
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div className="card home-card home-feed">
                <div className="home-card-head">
                  <h3>In the feed</h3>
                  <Link href="/posts" className="home-more">
                    All posts →
                  </Link>
                </div>
                {since.posts.length === 0 ? (
                  <p className="muted home-card-empty">
                    {since.replyCount
                      ? `No new posts, but ${plural(since.replyCount, "reply", "replies")} on older ones.`
                      : "No new posts in this stretch."}
                  </p>
                ) : (
                  <ul className="home-posts">
                    {since.posts.map((p) => (
                      <li key={p.id}>
                        <Link href="/posts">
                          <span className="home-post-title">{p.title}</span>
                          <span className="row-sub">
                            {p.author?.name ?? "A former member"} · {p.scope} · {timeAgo(p.created_at)}
                            {p.newReplies > 0 && ` · ${plural(p.newReplies, "reply", "replies")}`}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {since.postCount > since.posts.length && (
                      <li className="muted small home-posts-more">and {since.postCount - since.posts.length} more</li>
                    )}
                  </ul>
                )}
              </div>
            </div>

            {since.rsvps.length > 0 && (
              <div className="card home-rsvps">
                <div className="home-card-head">
                  <h3>New RSVPs</h3>
                  <Link href="/events" className="home-more">
                    All events →
                  </Link>
                </div>
                <div className="rows">
                {since.rsvps.map((g) => (
                  <Link key={g.eventId} href={`/events/${g.eventId}`} className="row rsvp-row">
                    <span style={{ minWidth: 0 }}>
                      <span className="row-title">{g.title}</span>
                      <span className="row-sub">{formatEventWhen(g.startsAt, g.timeZone)}</span>
                    </span>
                    <span className="rsvp-who">
                      {g.going.length > 0 && <Faces people={g.going} />}
                      <span className="muted small">
                        {[g.going.length && `${g.going.length} going`, g.notGoing && `${g.notGoing} can’t make it`].filter(Boolean).join(", ")}
                      </span>
                    </span>
                  </Link>
                ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* ---- Waiting on you ---- */}
      <section className="section" aria-labelledby="waiting-title">
        <div className="section-head">
          <h2 id="waiting-title">Waiting on you</h2>
        </div>
        {nothingWaiting ? (
          <div className="card card-pad home-quiet">
            <p>Nothing&rsquo;s waiting on you. No feedback to read, no polls to settle, and everyone you&rsquo;ve invited is in.</p>
          </div>
        ) : (
          <div className="stack home-waiting">
            {waiting.length > 0 && (
              <div className="card rows">
                {waiting.map((w) => (
                  <WaitingRow key={w.key} w={w} />
                ))}
              </div>
            )}
            {openFeedback.length > 0 && (
              <div className="card home-feedback">
                <div className="home-card-head">
                  <h3>
                    Feedback to look at <span className="count">{openFeedback.length}</span>
                  </h3>
                  <Link href="/feedback" className="home-more">
                    {openFeedback.length > FEEDBACK_SHOWN ? `All ${openFeedback.length} →` : "All feedback →"}
                  </Link>
                </div>
                <FeedbackList rows={openFeedback.slice(0, FEEDBACK_SHOWN)} view="open" />
              </div>
            )}
          </div>
        )}
      </section>

      {/* ---- Coming up ---- */}
      <section className="section" aria-labelledby="coming-title">
        <div className="section-head">
          <div>
            <h2 id="coming-title">Coming up</h2>
            <p>The next two weeks.</p>
          </div>
          <Link href="/events" className="home-more">
            All events →
          </Link>
        </div>
        {comingUp.length === 0 ? (
          <div className="card card-pad home-quiet">
            <p>Nothing on the calendar for the next two weeks.</p>
          </div>
        ) : (
          <div className="card rows">
            {comingUp.map((c) => {
              const zone = c.timeZone ?? "America/New_York";
              return (
                <Link key={c.key} href={c.href} className="row coming-row">
                  <span className="date-block" aria-hidden="true">
                    <span>{new Date(c.at).toLocaleDateString("en-US", { month: "short", timeZone: zone })}</span>
                    <strong>{new Date(c.at).toLocaleDateString("en-US", { day: "numeric", timeZone: zone })}</strong>
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span className="row-title">{c.title}</span>
                    <span className="row-sub">
                      {c.detail} · {c.allDay ? formatEventWhen(c.at, zone, true) : formatEventWhen(c.at, zone)}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <Link href="/insights" className="card card-pad home-insights">
        <span>
          <strong>Trends live in Insights.</strong> Weekly active members, how regular people are, and how pushes land.
        </span>
        <span aria-hidden="true">→</span>
      </Link>
    </>
  );
}

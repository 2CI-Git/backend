import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getCohorts } from "@/lib/data";
import { getEvents, getOneOnOneSettings, getSeries, getUpcomingOneOnOnes, type EventRow } from "@/lib/events";
import { EventList } from "./event-list";
import { calendlyToken } from "@/lib/calendly";
import { formatEventWhen } from "@/lib/format";
import { SeriesForm } from "./series-form";
import { OneOnOneForm } from "./one-on-one-form";
import { closesLabel, getPolls, isClosed, optionLabel } from "@/lib/polls";

export const metadata: Metadata = { title: "Events" };

const DONE: Record<string, string> = {
  published: "Published. It's in the app, and its audience is being notified.",
  cancelled: "Cancelled. Everyone it was for has been told.",
};

/** Upcoming (next monthly call per cohort only), drafts, and the last ten past events. */
function splitEvents(events: EventRow[], now = Date.now()) {
  const isPast = (e: EventRow) => new Date(e.ends_at ?? e.starts_at).getTime() < now;
  const nextCalls = new Set<string>();
  const upcoming = events.filter((e) => {
    if (e.status === "draft" || isPast(e)) return false;
    if (!e.series_id) return true;
    if (nextCalls.has(e.series_id)) return false;
    nextCalls.add(e.series_id);
    return true;
  });
  const drafts = events.filter((e) => e.status === "draft");
  const past = events.filter((e) => e.status !== "draft" && isPast(e)).reverse().slice(0, 10);
  return { upcoming, drafts, past };
}

export default async function EventsPage({ searchParams }: PageProps<"/events">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const done = typeof params.done === "string" ? DONE[params.done] : undefined;
  const [events, cohorts, series, settings, oneOnOnes, polls] = await Promise.all([
    getEvents(admin),
    getCohorts(admin),
    getSeries(admin),
    getOneOnOneSettings(admin),
    getUpcomingOneOnOnes(admin),
    getPolls(admin),
  ]);

  if (events === null) {
    return (
      <>
        <header className="page-head">
          <div>
            <p className="eyebrow">Events</p>
            <h1>What&rsquo;s coming up</h1>
          </div>
        </header>
        <div className="card empty">
          <h3>Almost ready</h3>
          <p>Events open up once the database change for events (0011) is applied.</p>
        </div>
      </>
    );
  }

  const { upcoming, drafts, past } = splitEvents(events);
  const connected = !!calendlyToken();

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Events</p>
          <h1>What&rsquo;s coming up</h1>
          <p className="lede">
            Add an event, choose who it&rsquo;s for, and it shows up in their Events tab with Add to Calendar and RSVPs.
            Publishing, moving, or cancelling an event notifies the people it&rsquo;s for.
          </p>
        </div>
        <div className="form-actions">
          {polls !== null && (
            <Link href="/events/polls/new" className="btn btn-quiet">
              Find a time
            </Link>
          )}
          <Link href="/events/new" className="btn btn-primary">
            New event
          </Link>
        </div>
      </header>

      {done && (
        <p className="notice notice-ok" role="status" style={{ marginBottom: 20 }}>
          {done}
        </p>
      )}

      {events.length === 0 ? (
        <div className="card empty">
          <h3>No events yet</h3>
          <p>The Back Room in April, or the next Open Circle, would make a good first one.</p>
          <Link href="/events/new" className="btn btn-primary" style={{ marginTop: 20 }}>
            Add an event
          </Link>
        </div>
      ) : (
        <div className="stack">
          <EventList title="Upcoming" rows={upcoming} cohorts={cohorts} />
          <EventList title="Drafts" rows={drafts} cohorts={cohorts} />
          <EventList title="Recent" rows={past} cohorts={cohorts} />
        </div>
      )}

      {polls !== null && polls.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div>
              <h2>Finding a time</h2>
              <p>Polls you&rsquo;ve sent. Open one to see who can make what and pick the winner.</p>
            </div>
          </div>
          <div className="card rows">
            {polls.slice(0, 8).map((p) => {
              const picked = p.options.find((o) => o.id === p.picked_option_id);
              const sub =
                p.status === "picked" && picked
                  ? `Picked ${optionLabel(picked).long}`
                  : `${p.answers.length} answered · ${isClosed(p) ? "closed" : "closes"} ${closesLabel(p.closes_on)}`;
              return (
                <Link key={p.id} href={`/events/polls/${p.id}`} className="row poll-row">
                  <span style={{ minWidth: 0 }}>
                    <span className="row-title">{p.title}</span>
                    <span className="row-sub" style={{ display: "block" }}>
                      {sub}
                    </span>
                  </span>
                  <span className={`status ${p.status === "open" ? (isClosed(p) ? "status-deactivated" : "status-invited") : "status-joined"}`}>
                    {p.status === "open" ? (isClosed(p) ? "Ready to pick" : "Open") : "Picked"}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Monthly cohort calls</h2>
            <p>Each cohort&rsquo;s video call, on a fixed pattern. Only that cohort sees its calls.</p>
          </div>
        </div>
        <div className="card rows">
          {cohorts.map((c) => {
            const s = series.find((x) => x.cohort_id === c.id);
            const summary = s
              ? `${["", "First", "Second", "Third", "Fourth"][s.week_of_month] ?? "Last"} ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][s.weekday]} · ${s.local_time.slice(0, 5)}`
              : "Not set up";
            return (
              <details key={c.id} className="edit">
                <summary className="row cohort-row" style={{ cursor: "pointer" }}>
                  <span className="cohort-num" aria-label={`Cohort ${c.number}`}>
                    {c.number}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span className="row-title">
                      {c.emoji && <span className="cohort-emoji">{c.emoji}</span>}
                      {c.name}
                    </span>
                    <span className="row-sub" style={{ display: "block" }}>
                      {summary}
                    </span>
                  </span>
                  <span className="form-actions">
                    <span className="btn btn-quiet btn-sm">
                      <span className="when-closed">{s ? "Edit" : "Set up"}</span>
                      <span className="when-open">Close</span>
                    </span>
                  </span>
                </summary>
                <div className="edit-panel">
                  <SeriesForm
                    cohort={c}
                    active={!!s}
                    initial={{
                      title: s?.title ?? `Cohort ${c.number} monthly call`,
                      week_of_month: s?.week_of_month ?? 2,
                      weekday: s?.weekday ?? 2,
                      local_time: s?.local_time.slice(0, 5) ?? "12:00",
                      duration_minutes: s?.duration_minutes ?? 60,
                      time_zone: s?.time_zone ?? "America/New_York",
                      video_url: s?.video_url ?? "",
                    }}
                  />
                </div>
              </details>
            );
          })}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>1:1s with you</h2>
            <p>
              Members book coaching and Council books a meeting. Both see what they have coming up.{" "}
              {connected ? "Calendly is connected and syncs every 15 minutes." : "Calendly isn't connected yet, so the app can't show booked times."}
            </p>
          </div>
        </div>
        <div className="card card-pad">
          <OneOnOneForm bookingUrl={settings.bookingUrl} councilUrl={settings.councilUrl} nudgeDays={settings.nudgeDays} missedDays={settings.missedDays} />
          {oneOnOnes.length > 0 && (
            <>
              <h3 className="group-title" style={{ marginTop: 24 }}>
                Booked <span className="count">{oneOnOnes.length}</span>
              </h3>
              <ul className="plain-list">
                {oneOnOnes.map((o) => (
                  <li key={o.calendly_uri}>
                    <strong>{o.member?.name ?? "Someone"}</strong> · {formatEventWhen(o.starts_at, "America/New_York")}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </>
  );
}

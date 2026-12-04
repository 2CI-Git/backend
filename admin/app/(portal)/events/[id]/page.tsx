import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getCohorts } from "@/lib/data";
import { EVENT_KIND_LABEL, getAreas, getEvent } from "@/lib/events";
import { formatEventWhen } from "@/lib/format";
import { EventForm } from "../event-form";
import { cancelEvent, deleteEvent, saveEvent } from "../actions";
import { valuesFor } from "../shared";
import { getPeople } from "../people";
import { ConfirmButton } from "@/components/confirm-button";

export const metadata: Metadata = { title: "Event" };

export default async function EventPage({ params, searchParams }: PageProps<"/events/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const saved = (await searchParams).saved === "1";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [event, cohorts, areas, people] = await Promise.all([getEvent(admin, id), getCohorts(admin), getAreas(admin), getPeople(admin)]);
  if (!event) notFound();

  const going = event.rsvps.filter((r) => r.response === "going" && r.member).map((r) => r.member!.name).sort();
  const notGoing = event.rsvps.filter((r) => r.response === "not_going" && r.member).map((r) => r.member!.name).sort();
  const cohort = event.series_id ? cohorts.find((c) => event.audiences.some((a) => a.cohort_id === c.id)) : null;

  return (
    <>
      <Link href="/events" className="back">
        ← Events
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">
            {EVENT_KIND_LABEL[event.kind]}
            {cohort ? ` · Cohort ${cohort.number}` : ""} · {event.status === "draft" ? "Draft" : event.status === "cancelled" ? "Cancelled" : "Live"}
          </p>
          <h1>{event.title}</h1>
          <p className="lede">{formatEventWhen(event.starts_at, event.time_zone, event.all_day, event.ends_at)}</p>
        </div>
        <div className="form-actions" style={{ justifyContent: "flex-end" }}>
          {event.status === "published" && (
            <ConfirmButton
              title={event.series_id ? "Cancel this month’s call?" : "Cancel this event?"}
              body="Everyone it’s for gets a notification, and it stays in their list marked cancelled. This can’t be undone."
              confirmLabel="Cancel event"
              action={cancelEvent.bind(null, event.id)}
            >
              Cancel event
            </ConfirmButton>
          )}
          {event.status === "draft" && (
            <ConfirmButton title="Delete this draft?" body="Nobody has seen it. It’s gone for good." confirmLabel="Delete" action={deleteEvent.bind(null, event.id)}>
              Delete
            </ConfirmButton>
          )}
        </div>
      </header>

      {event.status !== "draft" && event.rsvp_enabled && (
        <section className="card card-pad rsvp-summary" aria-label="RSVPs">
          <div>
            <h2 className="group-title">
              Going <span className="count">{going.length}</span>
            </h2>
            <p>{going.length ? going.join(", ") : "No one yet."}</p>
          </div>
          <div>
            <h2 className="group-title">
              Can&rsquo;t make it <span className="count">{notGoing.length}</span>
            </h2>
            <p>{notGoing.length ? notGoing.join(", ") : "No one."}</p>
          </div>
        </section>
      )}

      {event.status === "cancelled" ? (
        <div className="card empty">
          <h3>This event was cancelled</h3>
          <p>Members still see it in their list, marked cancelled, until the day passes.</p>
        </div>
      ) : (
        <EventForm
          action={saveEvent.bind(null, event.id)}
          initial={valuesFor(event)}
          status={event.status}
          isSeries={!!event.series_id}
          cohorts={cohorts}
          areas={areas}
          people={people}
          savedNotice={saved ? "Draft saved." : undefined}
        />
      )}

    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { getCohorts } from "@/lib/data";
import { getAreas, getEvents, type EventRow } from "@/lib/events";
import { formatEventWhen } from "@/lib/format";
import { getPolls } from "@/lib/polls";
import { getPeople } from "../../people";
import { PollForm } from "../poll-form";

export const metadata: Metadata = { title: "Find a time" };

/** Published events still ahead, which a poll can move. */
function movableEvents(events: EventRow[], now = Date.now()) {
  return events
    .filter((e) => e.status === "published" && new Date(e.starts_at).getTime() > now)
    .map((e) => ({ id: e.id, label: `${e.title} · ${formatEventWhen(e.starts_at, e.time_zone, e.all_day, e.ends_at)}` }));
}

export default async function NewPollPage({ searchParams }: PageProps<"/events/polls/new">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const [polls, events, cohorts, areas, people] = await Promise.all([getPolls(admin), getEvents(admin), getCohorts(admin), getAreas(admin), getPeople(admin)]);
  if (polls === null || events === null) redirect("/events");

  const movable = movableEvents(events);
  const purpose = params.purpose === "pattern" || params.purpose === "move" ? params.purpose : "new";

  return (
    <>
      <Link href="/events" className="back">
        ← Events
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Events</p>
          <h1>Find a time</h1>
          <p className="lede">Offer two to four times. Everyone you ask taps the ones that work, and you pick the winner.</p>
        </div>
      </header>
      <PollForm
        cohorts={cohorts}
        areas={areas}
        people={people}
        events={movable}
        initialPurpose={purpose}
        initialCohort={typeof params.cohort === "string" ? params.cohort : undefined}
        initialEvent={typeof params.event === "string" ? params.event : undefined}
      />
    </>
  );
}

import Link from "next/link";
import { EVENT_KIND_LABEL } from "@/lib/event-shared";
import type { EventRow } from "@/lib/events";
import { formatEventWhen, plural } from "@/lib/format";
import type { Cohort } from "@/lib/types";

function audienceLabel(e: EventRow, cohorts: Cohort[]) {
  if (e.for_everyone) return "Everyone";
  const parts: string[] = [];
  for (const a of e.audiences) {
    if (a.cohort_id) {
      const c = cohorts.find((x) => x.id === a.cohort_id);
      if (c) parts.push(`Cohort ${c.number}`);
    } else if (a.area) parts.push(a.area);
    else if (a.council) parts.push("Council");
  }
  const people = e.audiences.filter((a) => a.member_profile_id).length;
  if (people) parts.push(plural(people, "person", "people"));
  return parts.join(", ") || "Nobody yet";
}

export function EventList({ title, rows, cohorts }: { title: string; rows: EventRow[]; cohorts: Cohort[] }) {
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="group-title">
        {title} <span className="count">{rows.length}</span>
      </h2>
      <div className="card rows">
        {rows.map((e) => {
          const going = e.rsvps.filter((r) => r.response === "going").length;
          const d = new Date(e.starts_at);
          return (
            <Link key={e.id} href={`/events/${e.id}`} className={`row event-row${e.status === "cancelled" ? " is-cancelled" : ""}`}>
              <span className="date-block" aria-hidden="true">
                <span>{d.toLocaleDateString("en-US", { month: "short", timeZone: e.time_zone })}</span>
                <strong>{d.toLocaleDateString("en-US", { day: "numeric", timeZone: e.time_zone })}</strong>
              </span>
              <span style={{ minWidth: 0 }}>
                <span className="row-title">{e.title}</span>
                <span className="row-sub" style={{ display: "block" }}>
                  {formatEventWhen(e.starts_at, e.time_zone, e.all_day, e.ends_at)}
                  {e.place ? ` · ${e.place}` : e.video_url ? " · Video call" : ""}
                </span>
              </span>
              <span className="event-meta">
                <span className="scope">{EVENT_KIND_LABEL[e.kind]}</span>
                <span className={`scope${e.for_everyone ? "" : " scope-cohort"}`}>{audienceLabel(e, cohorts)}</span>
                {e.status === "cancelled" ? (
                  <span className="muted small">Cancelled</span>
                ) : e.status === "draft" ? (
                  <span className="muted small">Draft</span>
                ) : e.rsvp_enabled ? (
                  <span className="muted small">{going} going</span>
                ) : null}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}


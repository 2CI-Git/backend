import type { EventRow } from "@/lib/events";
import type { EventValues } from "./event-form";
import { isoToZoned } from "@/lib/format";

export function valuesFor(e: EventRow): EventValues {
  const start = isoToZoned(e.starts_at, e.time_zone);
  const end = isoToZoned(e.ends_at, e.time_zone);
  return {
    kind: e.kind,
    title: e.title,
    details: e.details,
    date: start.date,
    end_date: end.date || start.date,
    start_time: e.all_day ? "" : start.time,
    end_time: e.all_day ? "" : end.time,
    all_day: e.all_day,
    time_zone: e.time_zone,
    place: e.place,
    address: e.address,
    video_url: e.video_url,
    for_everyone: e.for_everyone,
    rsvp_enabled: e.rsvp_enabled,
    cohorts: e.audiences.filter((a) => a.cohort_id).map((a) => a.cohort_id!),
    areas: e.audiences.filter((a) => a.area).map((a) => a.area!),
    council: e.audiences.some((a) => a.council),
    members: e.audiences.filter((a) => a.member_profile_id).map((a) => a.member_profile_id!),
  };
}

export const BLANK: EventValues = {
  kind: "other",
  title: "",
  details: "",
  date: "",
  end_date: "",
  start_time: "",
  end_time: "",
  all_day: false,
  time_zone: "America/New_York",
  place: "",
  address: "",
  video_url: "",
  for_everyone: true,
  rsvp_enabled: true,
  cohorts: [],
  areas: [],
  council: false,
  members: [],
};

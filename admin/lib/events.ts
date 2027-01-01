import "server-only";
import type { Admin } from "@/lib/admin";

import { type EventKind } from "@/lib/event-shared";
export * from "@/lib/event-shared";

export type EventAudience = { cohort_id: string | null; area: string | null; council: boolean; member_profile_id: string | null };

export type EventRow = {
  id: string;
  kind: EventKind;
  title: string;
  details: string;
  starts_at: string;
  ends_at: string | null;
  time_zone: string;
  all_day: boolean;
  place: string;
  address: string;
  video_url: string;
  for_everyone: boolean;
  rsvp_enabled: boolean;
  status: "draft" | "published" | "cancelled";
  series_id: string | null;
  updated_at: string;
  audiences: EventAudience[];
  rsvps: { response: "going" | "not_going"; member: { id: string; name: string } | null }[];
};

const EVENT_COLUMNS =
  "id, kind, title, details, starts_at, ends_at, time_zone, all_day, place, address, video_url, for_everyone, rsvp_enabled, status, series_id, updated_at, audiences:event_audiences(cohort_id, area, council, member_profile_id), rsvps:event_rsvps(response, member:member_profiles(id, name))";

/** null when migration 0011 isn't applied yet. */
export async function getEvents({ db }: Admin): Promise<EventRow[] | null> {
  const { data, error } = await db.from("events").select(EVENT_COLUMNS).eq("is_sample", false).order("starts_at");
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return null;
    throw error;
  }
  return (data ?? []) as unknown as EventRow[];
}

export async function getEvent({ db }: Admin, id: string): Promise<EventRow | null> {
  const { data } = await db.from("events").select(EVENT_COLUMNS).eq("id", id).eq("is_sample", false).maybeSingle();
  return (data as unknown as EventRow) ?? null;
}

export type SeriesRow = {
  id: string;
  cohort_id: string;
  title: string;
  week_of_month: number;
  weekday: number;
  local_time: string;
  duration_minutes: number;
  time_zone: string;
  video_url: string;
  is_active: boolean;
};

export async function getSeries({ db }: Admin): Promise<SeriesRow[]> {
  const { data, error } = await db
    .from("event_series")
    .select("id, cohort_id, title, week_of_month, weekday, local_time, duration_minutes, time_zone, video_url, is_active")
    .eq("is_active", true);
  if (error) return [];
  return (data ?? []) as SeriesRow[];
}

export type OneOnOneSettings = { bookingUrl: string; councilUrl: string; nudgeDays: number; missedDays: number };

export async function getOneOnOneSettings({ db }: Admin): Promise<OneOnOneSettings> {
  const { data } = await db.from("app_settings").select("key, value").in("key", ["one_on_one_booking_url", "one_on_one_council_url", "one_on_one_nudge_days", "what_you_missed_days"]);
  const value = (key: string) => data?.find((r) => r.key === key)?.value;
  return {
    bookingUrl: String(value("one_on_one_booking_url") ?? ""),
    councilUrl: String(value("one_on_one_council_url") ?? ""),
    nudgeDays: Number(value("one_on_one_nudge_days") ?? 90),
    missedDays: Number(value("what_you_missed_days") ?? 14),
  };
}

export type OneOnOneRow = { calendly_uri: string; starts_at: string; status: string; member: { id: string; name: string; role: string } | null };

export async function getUpcomingOneOnOnes({ db }: Admin): Promise<OneOnOneRow[]> {
  const { data } = await db
    .from("one_on_ones")
    .select("calendly_uri, starts_at, status, member:member_profiles(id, name, role)")
    .eq("status", "active")
    .gte("starts_at", new Date().toISOString())
    .order("starts_at")
    .limit(20);
  return (data ?? []) as unknown as OneOnOneRow[];
}

/** Metro areas members are in, for audience picking. */
export async function getAreas({ db }: Admin): Promise<{ area: string; count: number }[]> {
  const { data } = await db.from("member_profiles").select("area").eq("is_active", true).eq("is_sample", false).neq("area", "");
  const counts = new Map<string, number>();
  for (const r of data ?? []) counts.set(r.area as string, (counts.get(r.area as string) ?? 0) + 1);
  return [...counts.entries()].map(([area, count]) => ({ area, count })).sort((a, b) => a.area.localeCompare(b.area));
}


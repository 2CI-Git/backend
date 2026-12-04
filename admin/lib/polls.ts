import "server-only";
import type { Admin } from "@/lib/admin";
import { EVENT_ZONES } from "@/lib/format";
import { WEEKDAYS, WEEKS } from "@/lib/event-shared";

/** Find a time polls for cohort calls (migration 0018). */

export type PollOption = {
  id: string;
  position: number;
  starts_at: string;
  time_zone: string;
  week_of_month: number | null;
  weekday: number | null;
  local_time: string | null;
  votes: { member_profile_id: string }[];
};

export type PollAudience = { cohort_id: string | null; area: string | null; council: boolean; member_profile_id: string | null };

export type PollRow = {
  id: string;
  cohort_id: string | null;
  purpose: "new" | "pattern" | "move";
  event_id: string | null;
  title: string;
  note: string;
  for_everyone: boolean;
  kind: string;
  place: string;
  duration_minutes: number;
  audiences: PollAudience[];
  closes_on: string;
  status: "open" | "picked" | "cancelled";
  picked_option_id: string | null;
  last_nudged_at: string | null;
  created_at: string;
  options: PollOption[];
  answers: { member_profile_id: string; none_work: boolean }[];
};

const COLUMNS =
  "id, cohort_id, purpose, event_id, title, note, for_everyone, kind, place, duration_minutes, audiences:time_poll_audiences(cohort_id, area, council, member_profile_id), closes_on, status, picked_option_id, last_nudged_at, created_at, options:time_poll_options!time_poll_options_poll_id_fkey(id, position, starts_at, time_zone, week_of_month, weekday, local_time, votes:time_poll_votes(member_profile_id)), answers:time_poll_answers(member_profile_id, none_work)";

function tidy(p: PollRow): PollRow {
  return { ...p, options: [...(p.options ?? [])].sort((a, b) => a.position - b.position) };
}

/** null when migration 0018 isn't applied yet. */
export async function getPolls({ db }: Admin): Promise<PollRow[] | null> {
  const { data, error } = await db
    .from("time_polls")
    .select(COLUMNS)
    .eq("is_sample", false)
    .neq("status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return null;
    throw error;
  }
  return ((data ?? []) as unknown as PollRow[]).map(tidy);
}

export async function getPoll({ db }: Admin, id: string): Promise<PollRow | null> {
  const { data } = await db.from("time_polls").select(COLUMNS).eq("id", id).eq("is_sample", false).maybeSingle();
  return data ? tidy(data as unknown as PollRow) : null;
}

/** The people a poll asks, for the results grid. */
export async function getPollPeople({ db }: Admin, pollId: string) {
  const { data: ids } = await db.rpc("time_poll_recipients", { p_poll: pollId, only_unanswered: false });
  const list = (ids as string[] | null) ?? [];
  if (!list.length) return [];
  const { data } = await db.from("member_profiles").select("id, name").in("id", list).order("name");
  return (data ?? []) as { id: string; name: string }[];
}

const zoneShort = (tz: string) => EVENT_ZONES.find((z) => z.id === tz)?.short ?? "";

function clock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

/** "2nd Tue" / "12:00 PM ET" for a pattern; "Tue, Jan 12" / "12:00 PM ET" for one call. */
export function optionLabel(o: PollOption): { top: string; bottom: string; long: string } {
  if (o.week_of_month !== null && o.weekday !== null && o.local_time) {
    const week = WEEKS.find((w) => w.value === o.week_of_month)?.label ?? "";
    const day = WEEKDAYS[o.weekday];
    const time = `${clock(o.local_time.slice(0, 5))} ${zoneShort(o.time_zone)}`.trim();
    const first = new Date(o.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: o.time_zone });
    return { top: `${week} ${day.slice(0, 3)}`, bottom: time, long: `${week} ${day} of the month, ${time} (first one ${first})` };
  }
  const d = new Date(o.starts_at);
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: o.time_zone });
  const time = `${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: o.time_zone })} ${zoneShort(o.time_zone)}`.trim();
  return { top: day, bottom: time, long: `${day}, ${time}` };
}

/** "Fri, Dec 11" for a closing day stored as a plain date. */
export function closesLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

export function isClosed(p: PollRow, today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" })) {
  return p.status !== "open" || p.closes_on < today;
}

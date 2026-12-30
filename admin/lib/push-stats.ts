import type { Admin } from "@/lib/admin";

/*
 * Pushes sent and opened per type, last 28 New York days (migration 0019).
 * Aggregate counts only: no member is recorded when a push is opened.
 */

export type PushStat = { topic: string; label: string; sent: number; opened: number };

const LABELS: Record<string, string> = {
  new_posts: "New posts and summaries",
  replies: "Replies",
  reactions: "Reactions",
  cohort_posts: "Cohort posts",
  council_posts: "Council posts",
  announcements: "Announcements",
  events: "New and changed events",
  event_reminders: "Event reminders",
  polls: "Find a time",
  new_members: "New members",
  what_you_missed: "What you missed",
  one_on_ones: "1:1 nudges",
};

const ORDER = Object.keys(LABELS);
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);

/** Null until migration 0019 is applied. */
export async function getPushStats({ db }: Admin): Promise<PushStat[] | null> {
  const { data, error } = await db.rpc("push_stats", { p_days: 28 });
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw error;
  }
  return ((data ?? []) as { topic: string; sent: number; opened: number }[])
    .filter((r) => LABELS[r.topic])
    .map((r) => ({ topic: r.topic, label: LABELS[r.topic], sent: Number(r.sent), opened: Number(r.opened) }))
    .sort((a, b) => ORDER.indexOf(a.topic) - ORDER.indexOf(b.topic));
}

/*
 * What members did after a reminder, last 90 New York days (migration 0025).
 * Totals only: the database never says who was reminded or who acted.
 */

export type ReminderOutcome = { key: string; label: string; goal: string; reminded: number; acted: number; open: number };

const OUTCOMES = [
  { key: "one_on_ones", label: "1:1 nudges", goal: "Booked within 14 days" },
  { key: "events", label: "“Are you coming?” reminders", goal: "Answered before the event, going or not" },
  { key: "polls", label: "Find a time reminders", goal: "Answered the poll" },
];

/** Null until migration 0025 is applied. */
export async function getReminderOutcomes({ db }: Admin): Promise<ReminderOutcome[] | null> {
  const { data, error } = await db.rpc("reminder_outcomes", { p_days: 90 });
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw error;
  }
  const rows = (data ?? []) as { reminder: string; reminded: number; acted: number; still_open: number }[];
  return OUTCOMES.map((o) => {
    const r = rows.find((x) => x.reminder === o.key);
    return { ...o, reminded: Number(r?.reminded ?? 0), acted: Number(r?.acted ?? 0), open: Number(r?.still_open ?? 0) };
  });
}

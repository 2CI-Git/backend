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

import type { Admin } from "@/lib/admin";
import type { RosterRow } from "@/lib/data";

/*
 * The Overview page's metrics, per Mark's spec (3 Dec 2026):
 * https://claude.ai/artifact/Pz6q1usd7F4bwuRKYhpYt9
 *
 * Active = at least one real visit (migration 0006). Headline numbers count
 * only members who have been invited or joined (Mark, 3 Dec), and leave
 * admins out; action counts include everyone. Days are New York calendar
 * days; trend weeks run Monday to Sunday.
 */

export type ActivityKind = "visit" | "post_opened" | "profile_viewed" | "profile_edited";
export type ActivityRow = { member_profile_id: string; active_on: string; kind: ActivityKind; count: number };
export type PostRow = { author_profile_id: string; type: string; cohort_id: string | null; created_at: string };
export type ReplyRow = { author_profile_id: string; created_at: string; post: { cohort_id: string | null } | null };
export type FeedbackRow = { member_profile_id: string; created_at: string };

type Person = { id: string; name: string; avatar_url: string };

export type ActionKey =
  | "posts_main"
  | "posts_cohort"
  | "announcements"
  | "replies_main"
  | "replies_cohort"
  | "feedback"
  | "profile_edited"
  | "post_opened"
  | "profile_viewed";

export const ACTION_LABEL: Record<ActionKey, string> = {
  posts_main: "Posts in the main feed",
  posts_cohort: "Posts in cohort spaces",
  announcements: "Announcements",
  replies_main: "Replies in the main feed",
  replies_cohort: "Replies in cohort spaces",
  feedback: "Feedback sent",
  profile_edited: "Profile edits",
  post_opened: "Posts opened",
  profile_viewed: "Profiles viewed",
};

/** Actions that only exist once the app reports them (migration 0006). */
export const TRACKED_ACTIONS: ActionKey[] = ["profile_edited", "post_opened", "profile_viewed"];

export type ActionTally = { total: number; people: number };

export type Metrics = {
  /** False until migration 0006 is applied. */
  tracking: boolean;
  eligible: number;
  weekly: {
    active: number;
    /** Average of the rolling-7-day count at 7, 14, 21, and 28 days ago. */
    baseline: number;
    /** Only a change of 3 or more people gets a direction. */
    direction: "up" | "down" | "flat";
    people: Person[];
  };
  monthly: { active: number };
  /** Calendar weeks, oldest first; the last is this week so far. */
  trend: { weekOf: string; active: number; eligible: number }[];
  /** How many eligible members were active in 4, 3, 2, 1, or 0 of the last 4 full weeks. */
  habit: { weeks: number; people: number }[];
  visits: { total: number; perActive: number | null };
  contributors: { week: number; month: number };
  /** Calendar weeks: this week so far, last week, and the 4 full weeks before this one averaged. */
  actions: { key: ActionKey; thisWeek: ActionTally; lastWeek: ActionTally; average: number }[];
  /** Active in the last 28 days, not in the last 14. Most recent first. */
  drifting: (Person & { lastVisit: string })[];
  /** New members grouped by the week they were invited, newest first. */
  activation: { weekOf: string; invited: number; firstWeek: number; weekFour: number | null }[];
};

// ---------------------------------------------------------------------------
// Dates (YYYY-MM-DD strings, New York calendar days)

export function todayInNewYork(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function mondayOf(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

function nyDay(iso: string): string {
  return todayInNewYork(new Date(iso));
}

/** How far back the page needs data: 12 trend weeks, plus room for week-4 activation. */
export function metricsSince(today: string): string {
  return addDays(mondayOf(today), -7 * 15);
}

// ---------------------------------------------------------------------------

export function computeMetrics(input: {
  today: string;
  roster: RosterRow[];
  activity: ActivityRow[];
  posts: PostRow[];
  replies: ReplyRow[];
  feedback: FeedbackRow[];
  tracking: boolean;
}): Metrics {
  const { today, roster, activity, posts, replies, feedback, tracking } = input;
  const thisMonday = mondayOf(today);

  // Headline numbers count only members who can use the app: invited or
  // joined, not deactivated or still waiting on an invite. Admins left out.
  const counted = roster.filter((r) => (r.access === "invited" || r.access === "joined") && r.role !== "admin");
  const countedIds = new Set(counted.map((r) => r.id));
  const person = (r: RosterRow): Person => ({ id: r.id, name: r.name, avatar_url: r.avatar_url });

  const visitDays = new Map<string, Set<string>>(); // member -> days with a visit
  let visitsThisWeek = 0;
  for (const a of activity) {
    if (a.kind !== "visit" || a.count <= 0) continue;
    if (!visitDays.has(a.member_profile_id)) visitDays.set(a.member_profile_id, new Set());
    visitDays.get(a.member_profile_id)!.add(a.active_on);
    if (countedIds.has(a.member_profile_id) && a.active_on >= thisMonday && a.active_on <= today) visitsThisWeek += a.count;
  }

  const activeBetween = (from: string, to: string, pool = counted) =>
    pool.filter((r) => [...(visitDays.get(r.id) ?? [])].some((d) => d >= from && d <= to));

  const weekActive = activeBetween(addDays(today, -6), today);
  const baselineCounts = [7, 14, 21, 28].map((back) => activeBetween(addDays(today, -6 - back), addDays(today, -back)).length);
  const baseline = Math.round(baselineCounts.reduce((a, b) => a + b, 0) / baselineCounts.length);
  const diff = weekActive.length - baseline;

  // Calendar-week trend. Eligibility for past weeks uses today's roster, which
  // is the best the database records.
  const trend = Array.from({ length: 12 }, (_, i) => {
    const weekOf = addDays(thisMonday, -7 * (11 - i));
    const end = i === 11 ? today : addDays(weekOf, 6);
    return { weekOf, active: activeBetween(weekOf, end).length, eligible: counted.length };
  });

  // Habit over the last 4 full calendar weeks.
  const fullWeeks = [1, 2, 3, 4].map((n) => addDays(thisMonday, -7 * n));
  const habitCounts = new Map<number, number>();
  for (const r of counted) {
    const days = [...(visitDays.get(r.id) ?? [])];
    const weeks = fullWeeks.filter((w) => days.some((d) => d >= w && d <= addDays(w, 6))).length;
    habitCounts.set(weeks, (habitCounts.get(weeks) ?? 0) + 1);
  }
  const habit = [4, 3, 2, 1, 0].map((weeks) => ({ weeks, people: habitCounts.get(weeks) ?? 0 }));

  // Contributors: counted members who posted (not announcements) or replied.
  const contributedSince = (from: string) => {
    const ids = new Set<string>();
    for (const p of posts) if (p.type !== "announcement" && nyDay(p.created_at) >= from) ids.add(p.author_profile_id);
    for (const r of replies) if (nyDay(r.created_at) >= from) ids.add(r.author_profile_id);
    return [...ids].filter((id) => countedIds.has(id)).length;
  };

  // Actions per calendar week, everyone included.
  type Event = { key: ActionKey; who: string; day: string; n: number };
  const events: Event[] = [
    ...posts.map((p) => ({
      key: (p.type === "announcement" ? "announcements" : p.cohort_id ? "posts_cohort" : "posts_main") as ActionKey,
      who: p.author_profile_id,
      day: nyDay(p.created_at),
      n: 1,
    })),
    ...replies.map((r) => ({
      key: (r.post?.cohort_id ? "replies_cohort" : "replies_main") as ActionKey,
      who: r.author_profile_id,
      day: nyDay(r.created_at),
      n: 1,
    })),
    ...feedback.map((f) => ({ key: "feedback" as ActionKey, who: f.member_profile_id, day: nyDay(f.created_at), n: 1 })),
    ...activity
      .filter((a) => a.kind !== "visit")
      .map((a) => ({ key: a.kind as ActionKey, who: a.member_profile_id, day: a.active_on, n: a.count })),
  ];
  const tally = (key: ActionKey, from: string, to: string): ActionTally => {
    const inRange = events.filter((e) => e.key === key && e.day >= from && e.day <= to);
    return { total: inRange.reduce((s, e) => s + e.n, 0), people: new Set(inRange.map((e) => e.who)).size };
  };
  const actions = (Object.keys(ACTION_LABEL) as ActionKey[]).map((key) => {
    const four = fullWeeks.map((w) => tally(key, w, addDays(w, 6)).total);
    return {
      key,
      thisWeek: tally(key, thisMonday, today),
      lastWeek: tally(key, fullWeeks[0], addDays(fullWeeks[0], 6)),
      average: Math.round((four.reduce((a, b) => a + b, 0) / 4) * 10) / 10,
    };
  });

  // Drifting away: a visit in the last 28 days, none in the last 14.
  const drifting = counted
    .map((r) => {
      const days = [...(visitDays.get(r.id) ?? [])].filter((d) => d <= today).sort();
      return { r, last: days[days.length - 1] };
    })
    .filter(({ last }) => last && last >= addDays(today, -27) && last < addDays(today, -13))
    .sort((a, b) => (a.last! < b.last! ? 1 : -1))
    .map(({ r, last }) => ({ ...person(r), lastVisit: last! }));

  // Activation, by the week each member was invited. Only members with a
  // login; admins left out.
  const groups = new Map<string, RosterRow[]>();
  for (const r of roster) {
    if (!r.invitedAt || r.role === "admin" || !r.user_id) continue;
    const invited = nyDay(r.invitedAt);
    if (invited < metricsSince(today)) continue;
    const key = mondayOf(invited);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const activation = [...groups.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([weekOf, members]) => {
      const visitedWithin = (r: RosterRow, from: number, to: number) => {
        const invited = nyDay(r.invitedAt!);
        return [...(visitDays.get(r.id) ?? [])].some((d) => {
          const n = dayDiff(invited, d);
          return n >= from && n <= to;
        });
      };
      // Week 4 is days 21 to 27 after the invite, so it's known once the
      // latest invite in the group is 28 days old.
      const youngest = members.map((r) => nyDay(r.invitedAt!)).sort().pop()!;
      const weekFourKnown = dayDiff(youngest, today) >= 28;
      return {
        weekOf,
        invited: members.length,
        firstWeek: members.filter((r) => visitedWithin(r, 0, 6)).length,
        weekFour: weekFourKnown ? members.filter((r) => visitedWithin(r, 21, 27)).length : null,
      };
    });

  const monthly = activeBetween(addDays(today, -27), today).length;

  return {
    tracking,
    eligible: counted.length,
    weekly: {
      active: weekActive.length,
      baseline,
      direction: diff >= 3 ? "up" : diff <= -3 ? "down" : "flat",
      people: weekActive.map(person),
    },
    monthly: { active: monthly },
    trend,
    habit,
    visits: {
      total: visitsThisWeek,
      perActive: (() => {
        const n = activeBetween(thisMonday, today).length;
        return n ? Math.round((visitsThisWeek / n) * 10) / 10 : null;
      })(),
    },
    contributors: { week: contributedSince(addDays(today, -6)), month: contributedSince(addDays(today, -27)) },
    actions,
    drifting,
    activation,
  };
}

const MISSING = new Set(["PGRST205", "42P01"]);

export async function getMetrics({ db }: Admin, roster: RosterRow[], now = new Date()): Promise<Metrics> {
  const today = todayInNewYork(now);
  const since = metricsSince(today);
  const sinceIso = new Date(`${addDays(since, -1)}T00:00:00Z`).toISOString();

  const [activity, posts, replies, feedback] = await Promise.all([
    db.from("member_daily_activity").select("member_profile_id, active_on, kind, count").gte("active_on", since),
    db.from("feed_posts").select("author_profile_id, type, cohort_id, created_at").gte("created_at", sinceIso),
    db.from("feed_replies").select("author_profile_id, created_at, post:feed_posts(cohort_id)").gte("created_at", sinceIso),
    db.from("member_feedback").select("member_profile_id, created_at").gte("created_at", sinceIso),
  ]);

  const tracking = !(activity.error && MISSING.has(activity.error.code));
  if (activity.error && tracking) throw activity.error;
  if (posts.error) throw posts.error;
  if (replies.error) throw replies.error;
  if (feedback.error && !MISSING.has(feedback.error.code)) throw feedback.error;

  // Only people on the roster count, which leaves out the App Review sample
  // network (migration 0008).
  const onRoster = new Set(roster.map((r) => r.id));
  return computeMetrics({
    today,
    roster,
    activity: tracking ? ((activity.data ?? []) as ActivityRow[]).filter((a) => onRoster.has(a.member_profile_id)) : [],
    posts: ((posts.data ?? []) as PostRow[]).filter((p) => onRoster.has(p.author_profile_id)),
    replies: ((replies.data ?? []) as unknown as ReplyRow[]).filter((r) => onRoster.has(r.author_profile_id)),
    feedback: ((feedback.data ?? []) as FeedbackRow[]).filter((f) => onRoster.has(f.member_profile_id)),
    tracking,
  });
}

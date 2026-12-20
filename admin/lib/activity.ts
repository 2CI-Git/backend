import type { Admin } from "@/lib/admin";
import type { RosterRow } from "@/lib/data";
import { addDays, mondayOf, todayInNewYork, type ActivityRow } from "@/lib/metrics";

/*
 * Person-by-person activity for the Activity tab and each member's page
 * (Mark, 20 Dec 2026). Built only from what the app already records: the
 * daily counts in member_daily_activity (migration 0006) and the rows members
 * create themselves (posts, replies, RSVPs, poll answers, referral shares,
 * feedback). Which posts someone read and whose profiles they opened are
 * never recorded, so they can't show here. Push opens are counted in total
 * only (the privacy page says so), so they aren't shown per person either.
 */

export const WINDOWS = [7, 28, 90] as const;
export type WindowDays = (typeof WINDOWS)[number];
export const WEEKS_SHOWN = 12;

/** Where someone is with the app, by their last real visit. */
export type ActivityState = "week" | "lately" | "drifting" | "quiet" | "invited" | "not-invited";

export const STATE_LABEL: Record<ActivityState, string> = {
  week: "This week",
  lately: "Last week",
  drifting: "Drifting",
  quiet: "Quiet",
  invited: "Not signed in",
  "not-invited": "Not invited",
};

export const STATE_HINT: Record<ActivityState, string> = {
  week: "Visited in the last 7 days",
  lately: "Last visit 8 to 13 days ago",
  drifting: "Last visit 2 to 4 weeks ago",
  quiet: "Signed in, but no visit in 4 weeks",
  invited: "Invited, hasn't signed in yet",
  "not-invited": "On the roster, no invite sent",
};

export const STATE_ORDER: ActivityState[] = ["week", "lately", "drifting", "quiet", "invited", "not-invited"];

export type Counts = {
  daysActive: number;
  visits: number;
  postsOpened: number;
  profilesViewed: number;
  profileEdits: number;
  posts: number;
  replies: number;
  rsvps: number;
  pollAnswers: number;
  referralShares: number;
  feedback: number;
};

export type MemberActivity = {
  member: RosterRow;
  state: ActivityState;
  lastVisit: string | null;
  /** Days with a visit in each of the last 12 Monday-to-Sunday weeks, oldest first; the last is this week so far. */
  weeks: { weekOf: string; days: number }[];
  counts: Counts;
  /** A phone is registered for notifications. */
  pushOn: boolean;
  /** "live" or "summary", when they've set it. */
  delivery: string | null;
  nextOneOnOne: string | null;
  lastOneOnOne: string | null;
};

type Stamped = { member_profile_id: string; created_at: string };
type Authored = { author_profile_id: string; created_at: string; type?: string };

export type ActivityInput = {
  today: string;
  windowDays: WindowDays;
  roster: RosterRow[];
  activity: ActivityRow[];
  posts: Authored[];
  replies: Authored[];
  rsvps: (Stamped & { response: string })[];
  pollAnswers: Stamped[];
  referrals: Stamped[];
  feedback: Stamped[];
  pushIds: string[];
  delivery: { member_profile_id: string; post_delivery: string | null }[];
  oneOnOnes: { member_profile_id: string; starts_at: string; status: string | null }[];
  now?: Date;
};

const nyDay = (iso: string) => todayInNewYork(new Date(iso));

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

export function stateFor(member: RosterRow, lastVisit: string | null, today: string): ActivityState {
  if (member.access === "not-invited") return "not-invited";
  if (member.access === "invited" && !lastVisit) return "invited";
  if (!lastVisit) return "quiet";
  const ago = dayDiff(lastVisit, today);
  if (ago <= 6) return "week";
  if (ago <= 13) return "lately";
  if (ago <= 27) return "drifting";
  return "quiet";
}

/** How far back to load: the 12 weeks shown, or the longest window. */
export function activitySince(today: string): string {
  const weeksBack = addDays(mondayOf(today), -7 * (WEEKS_SHOWN - 1));
  const windowBack = addDays(today, -(Math.max(...WINDOWS) - 1));
  return weeksBack < windowBack ? weeksBack : windowBack;
}

export function computeActivity(input: ActivityInput): MemberActivity[] {
  const { today, windowDays, roster } = input;
  const from = addDays(today, -(windowDays - 1));
  const inWindow = (day: string) => day >= from && day <= today;
  const thisMonday = mondayOf(today);
  const weekStarts = Array.from({ length: WEEKS_SHOWN }, (_, i) => addDays(thisMonday, -7 * (WEEKS_SHOWN - 1 - i)));
  const now = (input.now ?? new Date()).getTime();

  const blank = (): Counts => ({
    daysActive: 0,
    visits: 0,
    postsOpened: 0,
    profilesViewed: 0,
    profileEdits: 0,
    posts: 0,
    replies: 0,
    rsvps: 0,
    pollAnswers: 0,
    referralShares: 0,
    feedback: 0,
  });
  const counts = new Map<string, Counts>();
  const get = (id: string) => {
    if (!counts.has(id)) counts.set(id, blank());
    return counts.get(id)!;
  };

  const visitDays = new Map<string, Set<string>>();
  for (const a of input.activity) {
    if (a.count <= 0 || a.active_on > today) continue;
    if (a.kind === "visit") {
      if (!visitDays.has(a.member_profile_id)) visitDays.set(a.member_profile_id, new Set());
      visitDays.get(a.member_profile_id)!.add(a.active_on);
    }
    if (!inWindow(a.active_on)) continue;
    const c = get(a.member_profile_id);
    if (a.kind === "visit") c.visits += a.count;
    if (a.kind === "post_opened") c.postsOpened += a.count;
    if (a.kind === "profile_viewed") c.profilesViewed += a.count;
    if (a.kind === "profile_edited") c.profileEdits += a.count;
  }

  for (const p of input.posts) if (p.type !== "announcement" && inWindow(nyDay(p.created_at))) get(p.author_profile_id).posts++;
  for (const r of input.replies) if (inWindow(nyDay(r.created_at))) get(r.author_profile_id).replies++;
  for (const r of input.rsvps) if (r.response === "going" && inWindow(nyDay(r.created_at))) get(r.member_profile_id).rsvps++;
  for (const a of input.pollAnswers) if (inWindow(nyDay(a.created_at))) get(a.member_profile_id).pollAnswers++;
  for (const r of input.referrals) if (inWindow(nyDay(r.created_at))) get(r.member_profile_id).referralShares++;
  for (const f of input.feedback) if (inWindow(nyDay(f.created_at))) get(f.member_profile_id).feedback++;

  const push = new Set(input.pushIds);
  const delivery = new Map(input.delivery.map((d) => [d.member_profile_id, d.post_delivery]));
  const sessions = new Map<string, { next: string | null; last: string | null }>();
  for (const o of input.oneOnOnes) {
    if (o.status === "canceled") continue;
    const s = sessions.get(o.member_profile_id) ?? { next: null, last: null };
    const t = Date.parse(o.starts_at);
    if (t >= now) {
      if (!s.next || t < Date.parse(s.next)) s.next = o.starts_at;
    } else if (!s.last || t > Date.parse(s.last)) s.last = o.starts_at;
    sessions.set(o.member_profile_id, s);
  }

  return roster
    .filter((m) => m.access !== "deactivated")
    .map((member) => {
      const days = [...(visitDays.get(member.id) ?? [])].sort();
      const lastVisit = days.length ? days[days.length - 1] : null;
      const c = counts.get(member.id) ?? blank();
      c.daysActive = days.filter(inWindow).length;
      return {
        member,
        state: stateFor(member, lastVisit, today),
        lastVisit,
        weeks: weekStarts.map((weekOf) => ({
          weekOf,
          days: days.filter((d) => d >= weekOf && d <= addDays(weekOf, 6)).length,
        })),
        counts: c,
        pushOn: push.has(member.id),
        delivery: delivery.get(member.id) ?? null,
        nextOneOnOne: sessions.get(member.id)?.next ?? null,
        lastOneOnOne: sessions.get(member.id)?.last ?? null,
      };
    });
}

/** Loads and computes activity for the roster, or for one member when `only` is given. */
export async function getActivity(
  { db }: Admin,
  roster: RosterRow[],
  windowDays: WindowDays,
  only?: string,
  now = new Date(),
): Promise<MemberActivity[]> {
  const today = todayInNewYork(now);
  const since = activitySince(today);
  const sinceIso = new Date(`${addDays(since, -1)}T00:00:00Z`).toISOString();
  const scope = <Q,>(q: Q, col = "member_profile_id"): Q =>
    only ? (q as unknown as { eq: (c: string, v: string) => Q }).eq(col, only) : q;

  const [activity, posts, replies, rsvps, polls, referrals, feedback, tokens, delivery, oneOnOnes] = await Promise.all([
    scope(db.from("member_daily_activity").select("member_profile_id, active_on, kind, count").gte("active_on", since)),
    scope(db.from("feed_posts").select("author_profile_id, type, created_at").gte("created_at", sinceIso), "author_profile_id"),
    scope(db.from("feed_replies").select("author_profile_id, created_at").gte("created_at", sinceIso), "author_profile_id"),
    scope(db.from("event_rsvps").select("member_profile_id, response, created_at").gte("created_at", sinceIso)),
    scope(db.from("time_poll_answers").select("member_profile_id, created_at").gte("created_at", sinceIso)),
    scope(db.from("referral_events").select("member_profile_id, created_at").eq("kind", "shared").gte("created_at", sinceIso)),
    scope(db.from("member_feedback").select("member_profile_id, created_at").gte("created_at", sinceIso)),
    scope(db.from("device_tokens").select("member_profile_id")),
    scope(db.from("member_push_settings").select("member_profile_id, post_delivery")),
    scope(db.from("one_on_ones").select("member_profile_id, starts_at, status")),
  ]);

  const required = { activity, posts, replies };
  for (const r of Object.values(required)) if (r.error) throw r.error;
  // The rest are extras: a missing table leaves that column at zero rather
  // than taking the page down.
  const rows = <T,>(r: { data: unknown; error: unknown }) => (r.error ? [] : ((r.data ?? []) as T[]));

  return computeActivity({
    today,
    windowDays,
    roster,
    activity: rows<ActivityRow>(activity),
    posts: rows<Authored>(posts),
    replies: rows<Authored>(replies),
    rsvps: rows<Stamped & { response: string }>(rsvps),
    pollAnswers: rows<Stamped>(polls),
    referrals: rows<Stamped>(referrals),
    feedback: rows<Stamped>(feedback),
    pushIds: rows<{ member_profile_id: string }>(tokens).map((t) => t.member_profile_id),
    delivery: rows<{ member_profile_id: string; post_delivery: string | null }>(delivery),
    oneOnOnes: rows<{ member_profile_id: string; starts_at: string; status: string | null }>(oneOnOnes),
    now,
  });
}

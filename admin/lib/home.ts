import "server-only";
import type { Admin } from "@/lib/admin";
import { getAnnouncements, getFeedback, type FeedbackRow, type RosterRow } from "@/lib/data";
import { getEvents, getUpcomingOneOnOnes } from "@/lib/events";
import { getPolls, isClosed } from "@/lib/polls";
import { getActivity } from "@/lib/activity";
import { todayInNewYork } from "@/lib/metrics";

/*
 * Home is for someone who drops in now and then: what changed since they
 * were last here, then anything waiting on them, then what's coming up. Built
 * only from what the portal already reads elsewhere; nothing new is stored.
 */

type Person = { id: string; name: string; avatar_url: string | null };

export type Waiting = {
  key: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  people?: Person[];
};

export type FeedPost = {
  id: string;
  title: string;
  scope: string;
  author: Person | null;
  created_at: string;
  newReplies: number;
};

export type RsvpGroup = { eventId: string; title: string; startsAt: string; timeZone: string; going: Person[]; notGoing: number };

export type ComingUp = { key: string; at: string; timeZone?: string; allDay?: boolean; title: string; detail: string; href: string };

export type Home = {
  feedback: FeedbackRow[] | null;
  waiting: Waiting[];
  since: {
    visitors: (Person & { first: boolean })[];
    eligible: number;
    posts: FeedPost[];
    postCount: number;
    replyCount: number;
    rsvps: RsvpGroup[];
    rsvpCount: number;
    shares: number;
    clicks: number;
    newFeedback: number;
  };
  comingUp: ComingUp[];
};

const INVITE_GRACE_DAYS = 3;
const AHEAD_DAYS = 14;
const DAY = 86_400_000;

const nyDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const person = (p: { id: string; name: string; avatar_url?: string | null }): Person => ({ id: p.id, name: p.name, avatar_url: p.avatar_url ?? null });
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const plural = (n: number, a: string, b = `${a}s`) => `${n} ${n === 1 ? a : b}`;

export async function getHome(admin: Admin, roster: RosterRow[], sinceIso: string, now = new Date()): Promise<Home> {
  const { db } = admin;
  const today = todayInNewYork(now);
  const sinceDay = nyDay(sinceIso);
  const aheadIso = new Date(now.getTime() + AHEAD_DAYS * DAY).toISOString();
  const onRoster = new Map(roster.map((r) => [r.id, r]));
  const counted = roster.filter((r) => r.role !== "admin" && (r.access === "invited" || r.access === "joined"));

  const [feedback, polls, events, composed, oneOnOnes, activity, visits, posts, replies, rsvps, referrals] = await Promise.all([
    getFeedback(admin),
    getPolls(admin),
    getEvents(admin),
    getAnnouncements(admin),
    getUpcomingOneOnOnes(admin),
    getActivity(admin, roster, 28, undefined, now),
    // Every visit day since tracking began (3 Dec 2026): ~30 people, so small.
    db.from("member_daily_activity").select("member_profile_id, active_on").eq("kind", "visit").gt("count", 0),
    db
      .from("feed_posts")
      .select("id, title, type, created_at, author:member_profiles!feed_posts_author_profile_id_fkey(id, name, avatar_url, is_sample), cohort:cohorts(number)")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false }),
    db.from("feed_replies").select("post_id, author_profile_id, created_at").gte("created_at", sinceIso),
    db
      .from("event_rsvps")
      .select("response, created_at, event:events(id, title, starts_at, time_zone, is_sample), member:member_profiles(id, name, avatar_url)")
      .gte("created_at", sinceIso),
    db.from("referral_events").select("member_profile_id, kind, created_at").gte("created_at", sinceIso),
  ]);

  // ---- Waiting on you ---------------------------------------------------
  const waiting: Waiting[] = [];
  const openFeedback = feedback?.filter((f) => f.status !== "done") ?? null;

  for (const p of polls ?? []) {
    if (p.status !== "open" || !isClosed(p, today)) continue;
    const answered = new Set(p.answers.map((a) => a.member_profile_id)).size;
    waiting.push({
      key: `poll-${p.id}`,
      title: `Pick a time for ${p.title}`,
      detail: `The poll has closed. ${plural(answered, "person", "people")} answered.`,
      href: `/events/polls/${p.id}`,
      action: "See answers",
    });
  }

  const graceMs = INVITE_GRACE_DAYS * DAY;
  const stuck = roster.filter((r) => r.access === "invited" && r.invitedAt && now.getTime() - Date.parse(r.invitedAt) > graceMs);
  if (stuck.length) {
    waiting.push({
      key: "invites",
      title: `${plural(stuck.length, "person hasn’t", "people haven’t")} signed in since their invite`,
      detail: "A quick text usually does it. You can resend the invite from their page.",
      href: "/members?status=invited",
      action: "See who",
      people: stuck.map(person),
    });
  }

  const drifting = activity.filter((a) => a.state === "drifting" && a.member.role !== "admin");
  if (drifting.length) {
    waiting.push({
      key: "drifting",
      title: `${plural(drifting.length, "member is", "members are")} drifting away`,
      detail: "Here in the last month, not in the last two weeks. A note from you goes a long way.",
      href: "/members/activity?state=drifting",
      action: "See who",
      people: drifting.map((a) => person(a.member)),
    });
  }

  const postDrafts = (composed ?? []).filter((a) => a.status === "draft");
  if (postDrafts.length) {
    waiting.push({
      key: "post-drafts",
      title: postDrafts.length === 1 ? `A draft post: ${postDrafts[0].title}` : `${postDrafts.length} draft posts`,
      detail: "Started here and not sent yet.",
      href: postDrafts.length === 1 ? `/posts/${postDrafts[0].id}` : "/posts?view=drafts",
      action: postDrafts.length === 1 ? "Open" : "See drafts",
    });
  }

  const eventDrafts = (events ?? []).filter((e) => e.status === "draft");
  if (eventDrafts.length) {
    waiting.push({
      key: "event-drafts",
      title: eventDrafts.length === 1 ? `A draft event: ${eventDrafts[0].title}` : `${eventDrafts.length} draft events`,
      detail: "Members can’t see these until you publish them.",
      href: eventDrafts.length === 1 ? `/events/${eventDrafts[0].id}` : "/events",
      action: eventDrafts.length === 1 ? "Open" : "See events",
    });
  }

  const notInvited = roster.filter((r) => r.access === "not-invited");
  if (notInvited.length) {
    waiting.push({
      key: "not-invited",
      title: `${plural(notInvited.length, "person", "people")} on the roster without an invite`,
      detail: "Ready when you are. Send them all at once, or pick who goes first.",
      href: "/members/invite",
      action: "Invite",
      people: notInvited.map(person),
    });
  }

  // ---- Since you were last here -----------------------------------------
  const firstVisit = new Map<string, string>();
  const visitedSince = new Set<string>();
  for (const v of (visits.data ?? []) as { member_profile_id: string; active_on: string }[]) {
    const seen = firstVisit.get(v.member_profile_id);
    if (!seen || v.active_on < seen) firstVisit.set(v.member_profile_id, v.active_on);
    if (v.active_on >= sinceDay) visitedSince.add(v.member_profile_id);
  }
  const visitors = counted
    .filter((r) => visitedSince.has(r.id))
    .map((r) => ({ ...person(r), first: (firstVisit.get(r.id) ?? "") >= sinceDay }))
    .sort((a, b) => Number(b.first) - Number(a.first) || a.name.localeCompare(b.name));

  type RawPost = { id: string; title: string; type: string; created_at: string; author: unknown; cohort: unknown };
  const realPosts = ((posts.data ?? []) as RawPost[])
    .map((p) => ({ ...p, author: one(p.author as { id: string; name: string; avatar_url: string; is_sample: boolean }), cohort: one(p.cohort as { number: number }) }))
    .filter((p) => !p.author?.is_sample);
  const realReplies = ((replies.data ?? []) as { post_id: string; author_profile_id: string }[]).filter((r) => onRoster.has(r.author_profile_id));
  const repliesByPost = new Map<string, number>();
  for (const r of realReplies) repliesByPost.set(r.post_id, (repliesByPost.get(r.post_id) ?? 0) + 1);
  const feedPosts: FeedPost[] = realPosts.slice(0, 5).map((p) => ({
    id: p.id,
    title: p.title,
    scope: p.cohort ? `Cohort ${p.cohort.number}` : p.type === "announcement" ? "Announcement" : "Main feed",
    author: p.author ? person(p.author) : null,
    created_at: p.created_at,
    newReplies: repliesByPost.get(p.id) ?? 0,
  }));

  type RawRsvp = { response: string; event: unknown; member: unknown };
  const groups = new Map<string, RsvpGroup>();
  let rsvpCount = 0;
  for (const r of (rsvps.error ? [] : (rsvps.data ?? [])) as RawRsvp[]) {
    const e = one(r.event as { id: string; title: string; starts_at: string; time_zone: string; is_sample: boolean });
    const m = one(r.member as { id: string; name: string; avatar_url: string });
    if (!e || e.is_sample || !m || !onRoster.has(m.id)) continue;
    rsvpCount++;
    const g = groups.get(e.id) ?? { eventId: e.id, title: e.title, startsAt: e.starts_at, timeZone: e.time_zone, going: [], notGoing: 0 };
    if (r.response === "going") g.going.push(person(m));
    else g.notGoing++;
    groups.set(e.id, g);
  }

  const refs = (referrals.error ? [] : (referrals.data ?? [])) as { member_profile_id: string; kind: string }[];
  const realRefs = refs.filter((r) => onRoster.has(r.member_profile_id));

  // ---- Coming up --------------------------------------------------------
  const nowIso = now.toISOString();
  const comingUp: ComingUp[] = [];
  for (const e of events ?? []) {
    if (e.status !== "published" || e.starts_at < nowIso || e.starts_at > aheadIso) continue;
    const going = e.rsvps.filter((r) => r.response === "going").length;
    comingUp.push({
      key: `event-${e.id}`,
      at: e.starts_at,
      timeZone: e.time_zone,
      allDay: e.all_day,
      title: e.title,
      detail: e.rsvp_enabled ? `${going} going` : "Event",
      href: `/events/${e.id}`,
    });
  }
  for (const a of composed ?? []) {
    if (a.status !== "scheduled" || !a.send_at || a.send_at > aheadIso) continue;
    comingUp.push({ key: `post-${a.id}`, at: a.send_at, title: a.title, detail: "Scheduled post", href: `/posts/${a.id}` });
  }
  for (const p of polls ?? []) {
    if (p.status !== "open" || isClosed(p, today)) continue;
    const closes = new Date(`${p.closes_on}T23:59:00-05:00`).toISOString();
    if (closes > aheadIso) continue;
    comingUp.push({ key: `poll-${p.id}`, at: closes, allDay: true, title: p.title, detail: "Find a time closes", href: `/events/polls/${p.id}` });
  }
  for (const o of oneOnOnes) {
    if (o.starts_at > aheadIso || !o.member) continue;
    comingUp.push({ key: `1on1-${o.calendly_uri}`, at: o.starts_at, title: `1:1 with ${o.member.name}`, detail: o.member.role === "council" ? "Meeting" : "Coaching session", href: `/members/${o.member.id}` });
  }
  comingUp.sort((a, b) => a.at.localeCompare(b.at));

  return {
    feedback: openFeedback,
    waiting,
    since: {
      visitors,
      eligible: counted.length,
      posts: feedPosts,
      postCount: realPosts.length,
      replyCount: realReplies.length,
      rsvps: [...groups.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
      rsvpCount,
      shares: realRefs.filter((r) => r.kind !== "clicked").length,
      clicks: realRefs.filter((r) => r.kind === "clicked").length,
      newFeedback: (feedback ?? []).filter((f) => f.created_at >= sinceIso).length,
    },
    comingUp,
  };
}

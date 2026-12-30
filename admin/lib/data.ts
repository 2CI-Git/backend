import "server-only";
import { listAuthUsers, type Admin } from "@/lib/admin";
import { INVITE_UNSENT } from "@/lib/email";
import type { AccessStatus, AnnouncementStatus, Cohort, FeedbackStatus, PostType, Role } from "@/lib/types";

export type RosterRow = {
  id: string;
  name: string;
  email: string;
  role: Role;
  title: string;
  company: string;
  city: string;
  state: string;
  area: string;
  avatar_url: string;
  is_active: boolean;
  user_id: string | null;
  cohort_id: string | null;
  last_active_at: string | null;
  cohort: Pick<Cohort, "id" | "number" | "name"> | null;
  /** Every cohort they're in, lowest number first (migration 0014). */
  cohorts: Pick<Cohort, "id" | "number" | "name">[];
  cohortIds: string[];
  access: AccessStatus;
  invitedAt: string | null;
  lastSignInAt: string | null;
};

const PROFILE_COLUMNS =
  "id, name, email, role, title, company, city, state, area, avatar_url, is_active, user_id, cohort_id, last_active_at, cohort:cohorts(id, number, name), member_cohorts(cohort:cohorts(id, number, name))";

type CohortRef = Pick<Cohort, "id" | "number" | "name">;

/** Flattens the member_cohorts embed into a sorted list. */
function cohortsOf(p: unknown): { cohorts: CohortRef[]; cohortIds: string[] } {
  const rows = ((p as { member_cohorts?: { cohort: CohortRef | null }[] }).member_cohorts ?? [])
    .map((r) => r.cohort)
    .filter((c): c is CohortRef => !!c)
    .sort((a, b) => a.number - b.number);
  return { cohorts: rows, cohortIds: rows.map((c) => c.id) };
}

type AuthUser = Awaited<ReturnType<typeof listAuthUsers>>[number];

/** A profile with no login is "not invited" whether or not it is active yet:
 * pre-seeded profiles stay inactive (hidden from the app) until the invite
 * goes out. A login whose invite email never went out is "not invited" too,
 * unless they got in on their own. "Deactivated" means someone with a login was switched off. */
function accessFor(isActive: boolean, user: AuthUser | undefined): AccessStatus {
  if (!user) return "not-invited";
  if (!isActive) return "deactivated";
  if (user.last_sign_in_at) return "joined";
  return user.app_metadata?.[INVITE_UNSENT] ? "not-invited" : "invited";
}

export async function getRoster({ db }: Admin): Promise<RosterRow[]> {
  const [{ data, error }, users] = await Promise.all([
    // The App Review sample network (migration 0008) never shows in the portal.
    db.from("member_profiles").select(PROFILE_COLUMNS).eq("is_sample", false).order("name"),
    listAuthUsers(db),
  ]);
  if (error) throw error;
  const byId = new Map(users.map((u) => [u.id, u]));

  return (data ?? []).map((p) => {
    const user = p.user_id ? byId.get(p.user_id) : undefined;
    return {
      ...(p as unknown as Omit<RosterRow, "access" | "invitedAt" | "lastSignInAt" | "cohorts" | "cohortIds">),
      ...cohortsOf(p),
      access: accessFor(p.is_active, user),
      invitedAt: user?.invited_at ?? user?.created_at ?? null,
      lastSignInAt: user?.last_sign_in_at ?? null,
    };
  });
}

export type MemberDetail = RosterRow & {
  profile_headline: string;
  linkedin_url: string;
  onboarding_completed_at: string | null;
  phone_number: string;
  hide_phone: boolean;
  challengeIds: string[];
  goalIds: string[];
};

export async function getMember({ db }: Admin, id: string): Promise<MemberDetail | null> {
  const { data: p, error } = await db
    .from("member_profiles")
    .select(`${PROFILE_COLUMNS}, profile_headline, linkedin_url, onboarding_completed_at`)
    .eq("id", id)
    .eq("is_sample", false)
    .maybeSingle();
  if (error) throw error;
  if (!p) return null;

  const [phone, challenges, goals, user] = await Promise.all([
    db.from("member_phones").select("phone_number, hide_phone").eq("member_profile_id", id).maybeSingle(),
    db.from("member_affinity_labels").select("affinity_label_id").eq("member_profile_id", id),
    db.from("member_goals").select("goal_id").eq("member_profile_id", id),
    p.user_id ? db.auth.admin.getUserById(p.user_id) : Promise.resolve(null),
  ]);

  const authUser = user?.data.user ?? undefined;
  return {
    ...(p as unknown as MemberDetail),
    ...cohortsOf(p),
    access: accessFor(p.is_active, authUser),
    invitedAt: authUser?.invited_at ?? authUser?.created_at ?? null,
    lastSignInAt: authUser?.last_sign_in_at ?? null,
    phone_number: phone.data?.phone_number ?? "",
    hide_phone: phone.data?.hide_phone ?? false,
    challengeIds: (challenges.data ?? []).map((r) => r.affinity_label_id),
    goalIds: (goals.data ?? []).map((r) => r.goal_id),
  };
}

export async function getCohorts({ db }: Admin): Promise<Cohort[]> {
  const { data, error } = await db
    .from("cohorts")
    .select("id, number, name, city, starts_on, ends_on, status, emoji")
    .eq("is_sample", false)
    .eq("kind", "cohort")
    .order("number");
  if (error) throw error;
  return (data ?? []) as Cohort[];
}

/** The Council's private space (0023): a cohorts row with kind "council". Null if it isn't there. */
export async function getCouncilId({ db }: Admin): Promise<string | null> {
  const { data } = await db.from("cohorts").select("id").eq("kind", "council").eq("is_sample", false).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

export type PickOption = { id: string; name: string; sort_order: number; is_active: boolean; count: number };

export async function getPickLists({ db }: Admin): Promise<{ challenges: PickOption[]; goals: PickOption[] }> {
  const [labels, labelPicks, goals, goalPicks] = await Promise.all([
    db.from("affinity_labels").select("id, name, sort_order, is_active").eq("family", "challenge").order("sort_order"),
    db.from("member_affinity_labels").select("affinity_label_id, member:member_profiles!inner(is_active, is_sample)").eq("member.is_sample", false),
    db.from("goals").select("id, name, sort_order, is_active").order("sort_order"),
    db.from("member_goals").select("goal_id, member:member_profiles!inner(is_active, is_sample)").eq("member.is_sample", false),
  ]);
  for (const r of [labels, labelPicks, goals, goalPicks]) if (r.error) throw r.error;

  const tally = (rows: Record<string, unknown>[], key: string) => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const member = row.member as { is_active: boolean } | null;
      if (!member?.is_active) continue;
      const id = row[key] as string;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  };
  const labelCounts = tally(labelPicks.data ?? [], "affinity_label_id");
  const goalCounts = tally(goalPicks.data ?? [], "goal_id");

  return {
    challenges: (labels.data ?? []).map((l) => ({ ...l, count: labelCounts.get(l.id) ?? 0 })),
    goals: (goals.data ?? []).map((g) => ({ ...g, count: goalCounts.get(g.id) ?? 0 })),
  };
}

export type PostRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  created_at: string;
  author: { id: string; name: string; avatar_url: string } | null;
  cohort: { number: number | null; name: string; kind: string } | null;
  replies: {
    id: string;
    body: string;
    created_at: string;
    author: { id: string; name: string } | null;
    reactions?: ReactionRow[];
  }[];
  /** Missing until migration 0024 (reactions) is applied. */
  reactions?: ReactionRow[];
};

export async function getPosts({ db }: Admin, limit = 50): Promise<PostRow[]> {
  const reactions = "reactions:feed_reactions(kind, created_at, member:member_profiles(name))";
  const query = (withReactions: boolean) =>
    db
      .from("feed_posts")
      .select(
        "id, type, title, body, created_at, author:member_profiles!feed_posts_author_profile_id_fkey!inner(id, name, avatar_url, is_sample), cohort:cohorts(number, name, kind), " +
          `replies:feed_replies(id, body, created_at, author:member_profiles!feed_replies_author_profile_id_fkey(id, name)${withReactions ? `, ${reactions}` : ""})` +
          (withReactions ? `, ${reactions}` : ""),
      )
      .eq("author.is_sample", false)
      .order("created_at", { ascending: false })
      .order("created_at", { referencedTable: "feed_replies", ascending: true })
      .limit(limit);
  let { data, error } = await query(true);
  // Before migration 0024 there's no feed_reactions table to embed.
  if (error && MISSING_RELATION.has(error.code)) ({ data, error } = await query(false));
  if (error) throw error;
  return (data ?? []) as unknown as PostRow[];
}

export type ReactionRow = { kind: string; created_at: string; member: { name: string } | null };

const MISSING_RELATION = new Set(["PGRST200", "PGRST205", "42P01"]);

export type FeedbackRow = {
  id: string;
  body: string;
  source: "menu" | "shake" | "account_deletion";
  screen: string | null;
  app_version: string | null;
  os_version: string | null;
  device: string | null;
  status: FeedbackStatus;
  created_at: string;
  member: {
    id: string;
    name: string;
    email: string;
    avatar_url: string;
    phone: { phone_number: string | null } | null;
  } | null;
};

/**
 * Feedback members sent from the app, newest first. Returns null when the
 * table isn't there yet (migration 0004 not applied), so the page can say so
 * instead of failing.
 */
export async function getFeedback({ db }: Admin, limit = 200): Promise<FeedbackRow[] | null> {
  const { data, error } = await db
    .from("member_feedback")
    .select(
      "id, body, source, screen, app_version, os_version, device, status, created_at, member:member_profiles!inner(id, name, email, avatar_url, is_sample, phone:member_phones(phone_number))",
    )
    .eq("member.is_sample", false)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") return null;
    throw error;
  }
  return (data ?? []) as unknown as FeedbackRow[];
}

/** How many notes are still marked new, for the sidebar. 0 if anything fails. */
export async function countNewFeedback({ db }: Admin): Promise<number> {
  const { count, error } = await db
    .from("member_feedback")
    .select("id, member:member_profiles!inner(is_sample)", { count: "exact", head: true })
    .eq("status", "new")
    .eq("member.is_sample", false);
  return error ? 0 : (count ?? 0);
}

export type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  cohort_id: string | null;
  post_type: PostType;
  status: AnnouncementStatus;
  send_at: string | null;
  sent_at: string | null;
  post_id: string | null;
  created_at: string;
  updated_at: string;
  cohort: { number: number | null; name: string; city: string | null; kind: string } | null;
};

const ANNOUNCEMENT_COLUMNS =
  "id, title, body, cohort_id, post_type, status, send_at, sent_at, post_id, created_at, updated_at, cohort:cohorts(number, name, city, kind)";

/** All announcements, or null when the table isn't there yet (0005 not applied). */
export async function getAnnouncements({ db }: Admin): Promise<AnnouncementRow[] | null> {
  const { data, error } = await db.from("announcements").select(ANNOUNCEMENT_COLUMNS).order("created_at", { ascending: false });
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") return null;
    throw error;
  }
  return (data ?? []) as unknown as AnnouncementRow[];
}

export async function getAnnouncement({ db }: Admin, id: string): Promise<AnnouncementRow | null> {
  const { data } = await db.from("announcements").select(ANNOUNCEMENT_COLUMNS).eq("id", id).maybeSingle();
  return (data as unknown as AnnouncementRow) ?? null;
}

/** Who an announcement would reach: active members, and how many have a phone set up for notifications. */
export type Reach = { members: number; phones: number };

export async function getAudienceReach(admin: Admin): Promise<Record<string, Reach>> {
  const { db, profileId } = admin;
  const [{ data: members, error }, { data: tokens }, councilId] = await Promise.all([
    db.from("member_profiles").select("id, role, member_cohorts(cohort_id)").eq("is_active", true).eq("is_sample", false).neq("id", profileId),
    db.from("device_tokens").select("member_profile_id"),
    getCouncilId(admin),
  ]);
  if (error) throw error;
  const withPhone = new Set((tokens ?? []).map((t) => t.member_profile_id as string));
  const reach: Record<string, Reach> = { all: { members: 0, phones: 0 } };
  for (const m of members ?? []) {
    const has = withPhone.has(m.id) ? 1 : 0;
    reach.all.members += 1;
    reach.all.phones += has;
    const spaces = ((m.member_cohorts ?? []) as { cohort_id: string }[]).map((c) => c.cohort_id);
    // The Council is everyone with the council role (0023).
    if (councilId && m.role === "council") spaces.push(councilId);
    for (const id of spaces) {
      reach[id] ??= { members: 0, phones: 0 };
      reach[id].members += 1;
      reach[id].phones += has;
    }
  }
  return reach;
}

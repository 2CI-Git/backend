import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * Pulls Mark's 1:1s from Calendly into one_on_ones (migration 0011), matched
 * to members by the email they booked with: 2CI Coaching Sessions for anyone,
 * and the meeting Council books (0026) for Council only. Mark uses that same
 * meeting type with other people, so a member's booking of it isn't a 1:1 here.
 *
 * CALENDLY_TOKEN is a personal access token from Mark's Calendly account
 * (Integrations > API and webhooks). It is set in Vercel as a Secret and never
 * leaves the server. The booking pages come from app_settings, so changing
 * which event types are booked is a portal setting, not a deploy.
 */

const API = "https://api.calendly.com";

type ScheduledEvent = {
  uri: string;
  status: "active" | "canceled";
  start_time: string;
  end_time: string;
  /** When it was booked. Rescheduling makes a new event with its own. */
  created_at: string;
  event_type: string;
  location?: { join_url?: string | null } | null;
};
type Invitee = { email: string; status: string; cancel_url?: string; reschedule_url?: string };
type Page<T> = { collection: T[]; pagination: { next_page: string | null } };

export type SyncSummary = { events: number; matched: number; unmatched: number };

async function get<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url.startsWith("http") ? url : `${API}${url}`, {
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Calendly ${res.status} on ${url.replace(API, "")}`);
  return (await res.json()) as T;
}

async function all<T>(token: string, first: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = first;
  for (let i = 0; next && i < 20; i++) {
    const page: Page<T> = await get<Page<T>>(token, next);
    out.push(...page.collection);
    next = page.pagination.next_page;
  }
  return out;
}

/** Each event's invitees, a few requests at a time so the sync stays quick without flooding Calendly. */
async function inviteesOf(token: string, events: ScheduledEvent[]): Promise<Invitee[][]> {
  const out: Invitee[][] = [];
  for (let i = 0; i < events.length; i += 8) {
    out.push(...(await Promise.all(events.slice(i, i + 8).map((e) => all<Invitee>(token, `${e.uri}/invitees?count=100`)))));
  }
  return out;
}

export function calendlyToken(): string | null {
  return process.env.CALENDLY_TOKEN?.trim() || null;
}

export async function syncOneOnOnes(db: SupabaseClient, token: string): Promise<SyncSummary> {
  const [{ data: settings, error: settingsError }, { data: members, error: membersError }, extras] = await Promise.all([
    db.from("app_settings").select("key, value").in("key", ["one_on_one_booking_url", "one_on_one_council_url", "one_on_one_nudge_days"]),
    db.from("member_profiles").select("id, email, role").eq("is_active", true).eq("is_sample", false),
    // Confirmed extra emails (0012) match too. Empty if 0012 isn't applied yet.
    db.from("member_emails").select("email, member_profile_id").not("confirmed_at", "is", null),
  ]);
  if (settingsError) throw settingsError;
  if (membersError) throw membersError;
  const setting = (key: string) => settings?.find((s) => s.key === key)?.value;
  const link = (key: string) => String(setting(key) ?? "").replace(/\/$/, "");
  const councilUrl = link("one_on_one_council_url");
  const lookbackDays = Math.max(Number(setting("one_on_one_nudge_days") ?? 90), 90) + 30;

  const me = await get<{ resource: { uri: string } }>(token, "/users/me");
  const user = me.resource.uri;
  const types = await all<{ uri: string; scheduling_url: string }>(token, `/event_types?user=${encodeURIComponent(user)}&count=100`);
  const typeAt = (url: string) => types.find((t) => t.scheduling_url.replace(/\/$/, "") === url);
  const type = typeAt(link("one_on_one_booking_url"));
  if (!type) throw new Error("The booking link in Settings doesn't match any of Mark's Calendly event types");
  const councilType = councilUrl ? typeAt(councilUrl) : undefined;

  const min = new Date(Date.now() - lookbackDays * 86_400_000).toISOString();
  const max = new Date(Date.now() + 365 * 86_400_000).toISOString();
  const events = (
    await all<ScheduledEvent>(
      token,
      `/scheduled_events?user=${encodeURIComponent(user)}&min_start_time=${min}&max_start_time=${max}&count=100&sort=start_time:asc`,
    )
  ).filter((e) => e.event_type === type.uri || e.event_type === councilType?.uri);

  const byEmail = new Map((members ?? []).filter((m) => m.email).map((m) => [String(m.email).toLowerCase(), m.id as string]));
  const council = new Set((members ?? []).filter((m) => m.role === "council").map((m) => m.id as string));
  const active = new Set(byEmail.values());
  for (const extra of extras.data ?? []) {
    if (active.has(extra.member_profile_id)) byEmail.set(String(extra.email).toLowerCase(), extra.member_profile_id as string);
  }
  const rows: Record<string, unknown>[] = [];
  let unmatched = 0;
  const inviteeLists = await inviteesOf(token, events);
  for (const [index, event] of events.entries()) {
    const invitees = inviteeLists[index];
    const coaching = event.event_type === type.uri;
    const invitee = invitees.find((i) => {
      const id = byEmail.get(i.email.toLowerCase());
      return id !== undefined && (coaching || council.has(id));
    });
    if (!invitee) {
      // Mark's other meetings aren't bookings we failed to match.
      if (coaching) unmatched += 1;
      continue;
    }
    rows.push({
      calendly_uri: event.uri,
      member_profile_id: byEmail.get(invitee.email.toLowerCase()),
      starts_at: event.start_time,
      ends_at: event.end_time,
      booked_at: event.created_at,
      status: event.status === "canceled" || invitee.status === "canceled" ? "canceled" : "active",
      join_url: event.location?.join_url ?? "",
      reschedule_url: invitee.reschedule_url ?? "",
      cancel_url: invitee.cancel_url ?? "",
      synced_at: new Date().toISOString(),
    });
  }
  if (rows.length) {
    const { error } = await db.from("one_on_ones").upsert(rows, { onConflict: "calendly_uri" });
    if (error) throw error;
  }
  // Members' sessions are saved by now, so a bad Council link can't hold them up.
  if (councilUrl && !councilType) throw new Error("The Council booking link in Settings doesn't match any of Mark's Calendly event types");
  return { events: rows.length + unmatched, matched: rows.length, unmatched };
}

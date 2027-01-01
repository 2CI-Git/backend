"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, systemClient } from "@/lib/admin";
import { EVENT_KINDS, type EventKind } from "@/lib/event-shared";
import { EVENT_ZONES, zonedInputToIso } from "@/lib/format";
import { apnsConfig, drainPushQueue } from "@/lib/push";
import { calendlyToken, syncOneOnOnes } from "@/lib/calendly";

export type EventState = { ok?: string; error?: string; fieldErrors?: Record<string, string> };
export type EventIntent = "draft" | "publish" | "save";

const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const ZONES = new Set<string>(EVENT_ZONES.map((z) => z.id));

async function sendNow() {
  const config = apnsConfig();
  if (config) await drainPushQueue(systemClient(), config).catch((e) => console.error("push drain failed", e));
}

function readUrl(raw: string) {
  const v = raw.trim();
  if (!v) return "";
  const withScheme = /^https?:\/\//i.test(v) ? v.replace(/^http:/i, "https:") : `https://${v}`;
  try {
    return new URL(withScheme).toString();
  } catch {
    return null;
  }
}

function read(form: FormData) {
  const fieldErrors: Record<string, string> = {};
  const kind = String(form.get("kind") ?? "other") as EventKind;
  const title = String(form.get("title") ?? "").trim();
  const details = String(form.get("details") ?? "").trim();
  const date = String(form.get("date") ?? "");
  const endDate = String(form.get("end_date") ?? "") || date;
  const start = String(form.get("start_time") ?? "");
  const end = String(form.get("end_time") ?? "");
  const allDay = form.get("all_day") === "on";
  const timeZone = String(form.get("time_zone") ?? "America/New_York");
  const place = String(form.get("place") ?? "").trim();
  const address = String(form.get("address") ?? "").trim();
  const video = readUrl(String(form.get("video_url") ?? ""));
  const everyone = form.get("audience_mode") !== "some";
  const rsvp = form.get("rsvp_enabled") === "on";

  if (!EVENT_KINDS.includes(kind)) fieldErrors.kind = "Pick a kind.";
  if (!title) fieldErrors.title = "Give it a name.";
  else if (title.length > 120) fieldErrors.title = "Keep the name under 120 characters.";
  if (details.length > 4000) fieldErrors.details = "Keep it under 4,000 characters.";
  if (!ZONES.has(timeZone)) fieldErrors.time_zone = "Pick a time zone.";
  if (!DATE.test(date)) fieldErrors.date = "Pick a day.";
  if (allDay && !DATE.test(endDate)) fieldErrors.end_date = "Pick the last day.";
  if (!allDay && !TIME.test(start)) fieldErrors.start_time = "Pick a start time.";
  if (end && !TIME.test(end)) fieldErrors.end_time = "Check the end time.";
  if (place.length > 200) fieldErrors.place = "Keep it under 200 characters.";
  if (address.length > 300) fieldErrors.address = "Keep it under 300 characters.";
  if (video === null) fieldErrors.video_url = "That link doesn't look right.";

  let starts_at: string | null = null;
  let ends_at: string | null = null;
  if (!Object.keys(fieldErrors).length) {
    if (allDay) {
      starts_at = zonedInputToIso(`${date}T00:00`, timeZone);
      ends_at = zonedInputToIso(`${endDate}T23:59`, timeZone);
      if (endDate < date) fieldErrors.end_date = "The last day can't be before the first.";
    } else {
      starts_at = zonedInputToIso(`${date}T${start}`, timeZone);
      ends_at = end ? zonedInputToIso(`${date}T${end}`, timeZone) : null;
      if (ends_at && starts_at && ends_at <= starts_at) fieldErrors.end_time = "It has to end after it starts.";
    }
  }

  const audiences: { cohort_id?: string; area?: string; council?: boolean; member_profile_id?: string }[] = [];
  if (!everyone) {
    for (const v of form.getAll("cohorts")) if (UUID.test(String(v))) audiences.push({ cohort_id: String(v) });
    for (const v of form.getAll("areas")) if (String(v).trim()) audiences.push({ area: String(v).trim() });
    if (form.get("council") === "on") audiences.push({ council: true });
    for (const v of form.getAll("members")) if (UUID.test(String(v))) audiences.push({ member_profile_id: String(v) });
    if (!audiences.length) fieldErrors.audience = "Pick who it's for, or choose Everyone.";
  }

  if (Object.keys(fieldErrors).length) return { fieldErrors };
  return {
    values: {
      kind,
      title,
      details,
      starts_at: starts_at!,
      ends_at,
      time_zone: timeZone,
      all_day: allDay,
      place,
      address,
      video_url: video ?? "",
      for_everyone: everyone,
      rsvp_enabled: rsvp,
    },
    audiences,
  };
}

/** Saves a draft, publishes it (which notifies its audience), or saves changes to a live event. */
export async function saveEvent(id: string | null, _: EventState, form: FormData): Promise<EventState> {
  const admin = await requireAdmin();
  const { db } = admin;
  const intent = String(form.get("intent") ?? "draft") as EventIntent;
  if (!["draft", "publish", "save"].includes(intent)) return { error: "Something went wrong. Try again." };
  if (id && !UUID.test(id)) return { error: "That event couldn't be found." };

  let existing: { status: string; series_id: string | null; starts_at: string; ends_at: string | null } | null = null;
  if (id) {
    const { data } = await db.from("events").select("status, series_id, starts_at, ends_at").eq("id", id).maybeSingle();
    if (!data) return { error: "That event couldn't be found." };
    if (data.status === "cancelled") return { error: "This event was cancelled." };
    existing = data;
  }

  const parsed = read(form);
  if ("fieldErrors" in parsed) return { error: "Check the highlighted fields.", fieldErrors: parsed.fieldErrors };

  // A monthly call keeps its cohort audience; changing it by hand pins this month.
  const isSeries = !!existing?.series_id;
  const values: Record<string, unknown> = { ...parsed.values };
  if (isSeries) {
    delete values.for_everyone;
    delete values.kind;
    values.series_override = true;
  }

  const status = intent === "publish" ? "published" : intent === "draft" ? "draft" : existing?.status ?? "draft";
  if (intent === "publish" && new Date(parsed.values.starts_at).getTime() < Date.now() - 86_400_000) {
    return { error: "That date has passed. Pick an upcoming day." };
  }

  // Write the audience before the status flips, so the "new event" push goes
  // to the right people.
  const saved = id
    ? await db.from("events").update({ ...values, status: existing!.status }).eq("id", id).select("id").single()
    : await db.from("events").insert({ ...values, status: "draft", created_by: admin.profileId }).select("id").single();
  if (saved.error || !saved.data) return { error: "Couldn't save. Try again in a moment." };
  const eventId = saved.data.id as string;

  if (!isSeries) {
    await db.from("event_audiences").delete().eq("event_id", eventId);
    if (parsed.audiences.length) {
      const { error } = await db.from("event_audiences").insert(parsed.audiences.map((a) => ({ ...a, event_id: eventId })));
      if (error) return { error: "Saved, but the audience didn't. Try again in a moment." };
    }
  }

  if (status !== (existing?.status ?? "draft")) {
    const { error } = await db
      .from("events")
      .update({ status, published_at: status === "published" ? new Date().toISOString() : null })
      .eq("id", eventId);
    if (error) return { error: "Saved as a draft, but it didn't publish. Try again." };
  }
  await sendNow();

  revalidatePath("/events");
  if (!id) redirect(intent === "publish" ? "/events?done=published" : `/events/${eventId}?saved=1`);
  if (intent === "publish") redirect("/events?done=published");
  return { ok: existing?.status === "published" ? "Saved. If the time changed, members were told." : "Draft saved." };
}

/** Cancels a live event. Its audience is told; it stays in their list, marked cancelled. */
export async function cancelEvent(id: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return;
  await db.from("events").update({ status: "cancelled", series_override: true }).eq("id", id).eq("status", "published");
  await sendNow();
  revalidatePath("/events");
  redirect("/events?done=cancelled");
}

export async function deleteEvent(id: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return;
  await db.from("events").delete().eq("id", id).eq("status", "draft");
  revalidatePath("/events");
  redirect("/events");
}

// ---------------- Monthly cohort calls ----------------

export type SeriesState = { ok?: string; error?: string };

export async function saveSeries(cohortId: string, _: SeriesState, form: FormData): Promise<SeriesState> {
  const { db } = await requireAdmin();
  if (!UUID.test(cohortId)) return { error: "That cohort couldn't be found." };
  const week = Number(form.get("week_of_month"));
  const weekday = Number(form.get("weekday"));
  const time = String(form.get("local_time") ?? "");
  const duration = Number(form.get("duration_minutes") ?? 60);
  const timeZone = String(form.get("time_zone") ?? "America/New_York");
  const video = readUrl(String(form.get("video_url") ?? ""));
  const title = String(form.get("title") ?? "").trim().slice(0, 120);

  if (![1, 2, 3, 4, -1].includes(week) || !(weekday >= 0 && weekday <= 6)) return { error: "Pick which week and day." };
  if (!TIME.test(time)) return { error: "Pick a time." };
  if (!(duration >= 15 && duration <= 480)) return { error: "Pick a length." };
  if (!ZONES.has(timeZone)) return { error: "Pick a time zone." };
  if (video === null) return { error: "That video link doesn't look right." };
  if (!title) return { error: "Give the call a name." };

  const row = { cohort_id: cohortId, title, week_of_month: week, weekday, local_time: time, duration_minutes: duration, time_zone: timeZone, video_url: video, is_active: true };
  const { data: current } = await db.from("event_series").select("id").eq("cohort_id", cohortId).eq("is_active", true).maybeSingle();
  const saved = current
    ? await db.from("event_series").update(row).eq("id", current.id).select("id").single()
    : await db.from("event_series").insert(row).select("id").single();
  if (saved.error || !saved.data) return { error: "Couldn't save. Try again in a moment." };
  const { error } = await db.rpc("sync_event_series", { p_series: saved.data.id, months_ahead: 6 });
  if (error) return { error: "Saved, but the calls didn't update. Try again in a moment." };
  revalidatePath("/events");
  return { ok: current ? "Saved. Upcoming calls follow the new pattern." : "Monthly calls added for the next six months." };
}

export async function stopSeries(cohortId: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(cohortId)) return;
  const { data } = await db.from("event_series").select("id").eq("cohort_id", cohortId).eq("is_active", true).maybeSingle();
  if (data) {
    await db.from("event_series").update({ is_active: false }).eq("id", data.id);
    await db.rpc("sync_event_series", { p_series: data.id, months_ahead: 6 });
  }
  revalidatePath("/events");
}

// ---------------- 1:1s ----------------

export type OneOnOneState = { ok?: string; error?: string };

export async function saveOneOnOneSettings(_: OneOnOneState, form: FormData): Promise<OneOnOneState> {
  const { db } = await requireAdmin();
  const url = readUrl(String(form.get("booking_url") ?? ""));
  const councilRaw = String(form.get("council_url") ?? "").trim();
  const councilUrl = councilRaw ? readUrl(councilRaw) : "";
  const days = Number(form.get("nudge_days"));
  const missedDays = Number(form.get("missed_days"));
  if (!url || !/^https:\/\/calendly\.com\//i.test(url)) return { error: "Use the Calendly link for the session, like calendly.com/you/2ci-coaching-session." };
  if (councilRaw && (!councilUrl || !/^https:\/\/calendly\.com\//i.test(councilUrl))) return { error: "Use a Calendly link for Council too, or leave it empty to turn Council booking off." };
  if (!Number.isInteger(days) || days < 0 || days > 365) return { error: "Pick a number of days from 0 to 365." };
  if (!Number.isInteger(missedDays) || missedDays < 0 || missedDays > 365) return { error: "Pick a number of days from 0 to 365 for What you missed." };
  const now = new Date().toISOString();
  const { error } = await db.from("app_settings").upsert([
    { key: "one_on_one_booking_url", value: url.replace(/\/$/, ""), updated_at: now },
    { key: "one_on_one_council_url", value: (councilUrl || "").replace(/\/$/, ""), updated_at: now },
    { key: "one_on_one_nudge_days", value: days, updated_at: now },
    { key: "what_you_missed_days", value: missedDays, updated_at: now },
  ]);
  if (error) return { error: "Couldn't save. Try again in a moment." };
  revalidatePath("/events");
  const off = [!councilUrl && "Council booking", days === 0 && "1:1 nudges", missedDays === 0 && "What you missed"].filter(Boolean);
  return { ok: off.length ? `Saved. ${off.join(", ")} ${off.length > 1 ? "are" : "is"} off.` : "Saved." };
}

export async function syncCalendlyNow(_: OneOnOneState): Promise<OneOnOneState> {
  await requireAdmin();
  const token = calendlyToken();
  if (!token) return { error: "Calendly isn't connected yet. Add CALENDLY_TOKEN in Vercel, then redeploy." };
  try {
    const s = await syncOneOnOnes(systemClient(), token);
    revalidatePath("/events");
    return { ok: `Synced. ${s.matched} of ${s.events} sessions matched a member${s.unmatched ? `; ${s.unmatched} booked with an email no member has` : ""}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Calendly sync failed." };
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, systemClient } from "@/lib/admin";
import { EVENT_KINDS, type EventKind } from "@/lib/event-shared";
import { EVENT_ZONES, zonedInputToIso } from "@/lib/format";
import { apnsConfig, drainPushQueue } from "@/lib/push";

export type PollState = { error?: string; fieldErrors?: Record<string, string> };
export type PollActionState = { ok?: string; error?: string };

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

/** Starts a Find a time poll and sends its one push. */
export async function createPoll(_: PollState, form: FormData): Promise<PollState> {
  const admin = await requireAdmin();
  const { db } = admin;
  const fieldErrors: Record<string, string> = {};
  const purpose = String(form.get("purpose") ?? "new");
  const note = String(form.get("note") ?? "").trim();
  const closesOn = String(form.get("closes_on") ?? "");
  const zone = String(form.get("time_zone") ?? "America/New_York");

  if (!["new", "pattern", "move"].includes(purpose)) fieldErrors.purpose = "Pick what it's for.";
  if (note.length > 500) fieldErrors.note = "Keep it under 500 characters.";
  if (!DATE.test(closesOn)) fieldErrors.closes_on = "Pick the last day to answer.";
  if (!ZONES.has(zone)) fieldErrors.time_zone = "Pick a time zone.";

  const poll: Record<string, unknown> = { purpose, note, closes_on: closesOn, created_by: admin.profileId };
  const audiences: Record<string, unknown>[] = [];

  if (purpose === "new") {
    const kind = String(form.get("kind") ?? "other") as EventKind;
    const title = String(form.get("title") ?? "").trim();
    const place = String(form.get("place") ?? "").trim();
    const address = String(form.get("address") ?? "").trim();
    const video = readUrl(String(form.get("video_url") ?? ""));
    const duration = Number(form.get("duration_minutes") ?? 60);
    const everyone = form.get("audience_mode") === "all";
    if (!EVENT_KINDS.includes(kind) || kind === "cohort_call") fieldErrors.kind = "Pick a kind.";
    if (!title) fieldErrors.title = "Give it a name.";
    else if (title.length > 120) fieldErrors.title = "Keep the name under 120 characters.";
    if (place.length > 200) fieldErrors.place = "Keep it under 200 characters.";
    if (address.length > 300) fieldErrors.address = "Keep it under 300 characters.";
    if (video === null) fieldErrors.video_url = "That link doesn't look right.";
    if (!(duration >= 15 && duration <= 480)) fieldErrors.duration_minutes = "Pick a length.";
    if (!everyone) {
      for (const v of form.getAll("cohorts")) if (UUID.test(String(v))) audiences.push({ cohort_id: String(v) });
      for (const v of form.getAll("areas")) if (String(v).trim()) audiences.push({ area: String(v).trim() });
      if (form.get("council") === "on") audiences.push({ council: true });
      for (const v of form.getAll("members")) if (UUID.test(String(v))) audiences.push({ member_profile_id: String(v) });
      if (!audiences.length) fieldErrors.audience = "Pick who to ask, or choose Everyone.";
    }
    Object.assign(poll, { kind, title, place, address, video_url: video ?? "", duration_minutes: duration, for_everyone: everyone });
  } else if (purpose === "pattern") {
    const cohortId = String(form.get("cohort_id") ?? "");
    const { data: cohort } = UUID.test(cohortId) ? await db.from("cohorts").select("id, number").eq("id", cohortId).maybeSingle() : { data: null };
    if (!cohort) fieldErrors.cohort_id = "Pick a cohort.";
    else {
      Object.assign(poll, { cohort_id: cohort.id, title: `Cohort ${cohort.number} monthly call`, kind: "cohort_call" });
      audiences.push({ cohort_id: cohort.id });
    }
  } else {
    const eventId = String(form.get("event_id") ?? "");
    const { data: event } = UUID.test(eventId)
      ? await db.from("events").select("id, title, for_everyone, kind, audiences:event_audiences(cohort_id, area, council, member_profile_id)").eq("id", eventId).maybeSingle()
      : { data: null };
    if (!event) fieldErrors.event_id = "Pick the event to move.";
    else {
      Object.assign(poll, { event_id: event.id, title: event.title, kind: event.kind, for_everyone: event.for_everyone });
      for (const a of (event.audiences ?? []) as Record<string, unknown>[]) audiences.push(a);
    }
  }

  // Two to four options.
  const options: Record<string, unknown>[] = [];
  for (let i = 0; i < 4; i++) {
    if (purpose === "pattern") {
      const week = String(form.get(`week_${i}`) ?? "");
      const day = String(form.get(`weekday_${i}`) ?? "");
      const time = String(form.get(`time_${i}`) ?? "");
      if (!week && !time) continue;
      if (![1, 2, 3, 4, -1].includes(Number(week)) || !(Number(day) >= 0 && Number(day) <= 6) || !TIME.test(time)) {
        fieldErrors[`option_${i}`] = "Pick the week, day, and time.";
        continue;
      }
      options.push({ position: i, week_of_month: Number(week), weekday: Number(day), local_time: time, time_zone: zone });
    } else {
      const date = String(form.get(`date_${i}`) ?? "");
      const time = String(form.get(`time_${i}`) ?? "");
      if (!date && !time) continue;
      const iso = DATE.test(date) && TIME.test(time) ? zonedInputToIso(`${date}T${time}`, zone) : null;
      if (!iso) {
        fieldErrors[`option_${i}`] = "Pick a day and a time.";
        continue;
      }
      if (new Date(iso).getTime() < Date.now()) {
        fieldErrors[`option_${i}`] = "That time has already passed.";
        continue;
      }
      options.push({ position: i, starts_at: iso, time_zone: zone });
    }
  }
  if (options.length < 2 && !Object.keys(fieldErrors).some((k) => k.startsWith("option_"))) fieldErrors.options = "Offer at least two times.";

  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const { data: saved, error } = await db.from("time_polls").insert(poll).select("id").single();
  if (error || !saved) return { error: "Couldn't start the poll. Try again in a moment." };
  if (audiences.length) await db.from("time_poll_audiences").insert(audiences.map((a) => ({ ...a, poll_id: saved.id })));
  const added = await db.from("time_poll_options").insert(options.map((o) => ({ ...o, poll_id: saved.id })));
  if (added.error) {
    await db.from("time_polls").delete().eq("id", saved.id);
    return { error: "Couldn't save the times. Try again in a moment." };
  }
  await db.rpc("open_time_poll", { p_poll: saved.id });
  await sendNow();
  revalidatePath("/events");
  redirect(`/events/polls/${saved.id}?sent=1`);
}

/** Picks the winning time: makes the event, sets the monthly pattern, or moves the event. */
export async function pickOption(pollId: string, optionId: string): Promise<PollActionState> {
  const { db } = await requireAdmin();
  if (!UUID.test(pollId) || !UUID.test(optionId)) return { error: "That time couldn't be found." };
  const { error } = await db.rpc("pick_time_poll", { p_poll: pollId, p_option: optionId });
  if (error) return { error: error.hint === "2ci" ? error.message : "Couldn't pick that time. Try again in a moment." };
  await sendNow();
  revalidatePath("/events");
  revalidatePath(`/events/polls/${pollId}`);
  return { ok: "Picked. Everyone asked has been told." };
}

export async function nudgePoll(pollId: string): Promise<PollActionState> {
  const { db } = await requireAdmin();
  if (!UUID.test(pollId)) return { error: "That poll couldn't be found." };
  const { data, error } = await db.rpc("nudge_time_poll", { p_poll: pollId });
  if (error) return { error: error.hint === "2ci" ? error.message : "Couldn't send the nudge. Try again in a moment." };
  await sendNow();
  revalidatePath(`/events/polls/${pollId}`);
  return { ok: data ? `Nudged. ${data} ${data === 1 ? "phone" : "phones"} will get it.` : "Nudged. Nobody left has notifications on, though." };
}

export async function cancelPoll(pollId: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(pollId)) return;
  await db.from("time_polls").update({ status: "cancelled" }).eq("id", pollId).eq("status", "open");
  revalidatePath("/events");
  redirect("/events");
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, systemClient } from "@/lib/admin";
import { easternInputToIso } from "@/lib/format";
import { apnsConfig, drainPushQueue } from "@/lib/push";
import { POST_TYPES, type PostType } from "@/lib/types";

export type AnnouncementState = { ok?: string; error?: string; fieldErrors?: Record<string, string> };

export type Intent = "draft" | "schedule" | "send";

const UUID = /^[0-9a-f-]{36}$/i;

async function read(form: FormData, intent: Intent, cohortIds: Set<string>) {
  const title = String(form.get("title") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  const audience = String(form.get("audience") ?? "");
  const postType = String(form.get("post_type") ?? "announcement") as PostType;
  const when = String(form.get("send_at") ?? "");
  const fieldErrors: Record<string, string> = {};

  if (!title) fieldErrors.title = "Give it a headline. It's the bold line on the lock screen.";
  else if (title.length > 120) fieldErrors.title = "Keep the headline under 120 characters.";
  if (!body) fieldErrors.body = "Write the message.";
  else if (body.length > 4000) fieldErrors.body = "Keep it under 4,000 characters.";
  if (audience && !cohortIds.has(audience)) fieldErrors.audience = "Pick everyone or one cohort.";
  if (!POST_TYPES.includes(postType)) fieldErrors.post_type = "Pick a type.";

  let send_at: string | null = null;
  if (intent === "schedule") {
    send_at = when ? easternInputToIso(when) : null;
    if (!send_at) fieldErrors.send_at = "Pick a day and time.";
    else if (new Date(send_at).getTime() < Date.now() + 60_000) fieldErrors.send_at = "Pick a time at least a minute from now.";
  } else if (when) {
    // Keep a typed time on a draft so it's there when they schedule it.
    send_at = easternInputToIso(when);
  }

  if (Object.keys(fieldErrors).length) return { fieldErrors };
  return {
    values: {
      title,
      body,
      cohort_id: audience || null,
      post_type: postType,
      send_at,
      status: intent === "schedule" ? ("scheduled" as const) : ("draft" as const),
    },
  };
}

/** Saves the form as a draft, schedules it, or sends it now. */
export async function saveAnnouncement(id: string | null, _: AnnouncementState, form: FormData): Promise<AnnouncementState> {
  const admin = await requireAdmin();
  const intent = String(form.get("intent") ?? "draft") as Intent;
  if (!["draft", "schedule", "send"].includes(intent)) return { error: "Something went wrong. Try again." };
  const { db } = admin;
  if (id && !UUID.test(id)) return { error: "That post couldn't be found." };

  if (id) {
    const { data: existing } = await db.from("announcements").select("status").eq("id", id).maybeSingle();
    if (!existing) return { error: "That post couldn't be found." };
    if (existing.status === "sent") return { error: "This one has already gone out." };
  }

  const { data: cohorts } = await db.from("cohorts").select("id").eq("is_sample", false);
  const parsed = await read(form, intent, new Set((cohorts ?? []).map((c) => c.id as string)));
  if ("fieldErrors" in parsed) return { error: "Check the highlighted fields.", fieldErrors: parsed.fieldErrors };

  const row = { ...parsed.values, ...(id ? {} : { created_by: admin.profileId }) };
  const saved = id
    ? await db.from("announcements").update(row).eq("id", id).neq("status", "sent").select("id").single()
    : await db.from("announcements").insert(row).select("id").single();
  if (saved.error || !saved.data) return { error: "Couldn't save. Try again in a moment." };
  const savedId = saved.data.id as string;

  if (intent === "send") {
    const { error } = await db.rpc("publish_announcement", { p_id: savedId });
    if (error) return { error: "Saved as a draft, but it didn't send. Try again in a moment." };
    // The database also asks for a send; doing it here makes "now" mean now.
    const config = apnsConfig();
    if (config) await drainPushQueue(systemClient(), config).catch((e) => console.error("push drain failed", e));
  }

  revalidatePath("/posts", "layout");
  revalidatePath("/");
  if (intent === "draft") {
    if (!id) redirect(`/posts/${savedId}?saved=1`);
    return { ok: "Draft saved." };
  }
  redirect(intent === "send" ? "/posts?view=sent&done=sent" : "/posts?view=scheduled&done=scheduled");
}

/** A scheduled announcement goes back to being a draft. */
export async function unscheduleAnnouncement(id: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return;
  await db.from("announcements").update({ status: "draft" }).eq("id", id).eq("status", "scheduled");
  revalidatePath("/posts", "layout");
  revalidatePath("/");
  redirect(`/posts/${id}`);
}

/** Drafts and scheduled announcements can be deleted; sent ones live on as posts. */
export async function deleteAnnouncement(id: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return;
  await db.from("announcements").delete().eq("id", id).neq("status", "sent");
  revalidatePath("/posts", "layout");
  revalidatePath("/");
  redirect("/posts?view=drafts");
}

"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, systemClient } from "@/lib/admin";
import { apnsConfig, drainPushQueue } from "@/lib/push";

const UUID = /^[0-9a-f-]{36}$/i;

export async function deletePost(id: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return;
  // Replies go with the post (on delete cascade).
  await db.from("feed_posts").delete().eq("id", id);
  revalidatePath("/posts");
}

export async function deleteReply(id: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return;
  await db.from("feed_replies").delete().eq("id", id);
  revalidatePath("/posts");
}

export type ReplyState = { ok?: string; error?: string; sentAt?: number };

/**
 * Replies as the signed-in admin, exactly like a reply from the app: the
 * database queues the usual reply pushes (everyone in the conversation,
 * never the person replying), and they go out right away.
 */
export async function addReply(postId: string, _prev: ReplyState, form: FormData): Promise<ReplyState> {
  const { db, profileId } = await requireAdmin();
  if (!UUID.test(postId)) return { error: "That post isn't available." };
  const body = String(form.get("body") ?? "").trim();
  if (!body) return { error: "Write a reply first." };
  if (body.length > 4000) return { error: "That's a long one. Keep it under 4,000 characters." };

  const { error } = await db.from("feed_replies").insert({ post_id: postId, author_profile_id: profileId, body });
  if (error) return { error: "Couldn't post your reply. Try again in a moment." };

  const config = apnsConfig();
  if (config) await drainPushQueue(systemClient(), config).catch((e) => console.error("push drain failed", e));
  revalidatePath("/posts");
  return { ok: "Replied.", sentAt: Date.now() };
}

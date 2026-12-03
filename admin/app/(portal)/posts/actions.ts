"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";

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

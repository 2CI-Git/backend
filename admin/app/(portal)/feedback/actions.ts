"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { FEEDBACK_STATUSES, type FeedbackStatus } from "@/lib/types";

const UUID = /^[0-9a-f-]{36}$/i;

export async function setFeedbackStatus(id: string, status: FeedbackStatus) {
  const { db } = await requireAdmin();
  if (!UUID.test(id) || !FEEDBACK_STATUSES.includes(status)) return;
  await db.from("member_feedback").update({ status }).eq("id", id);
  revalidatePath("/feedback");
  revalidatePath("/", "layout");
}

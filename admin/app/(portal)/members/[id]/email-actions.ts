"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";

export type ExtraEmailState = { ok?: string; error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f-]{36}$/i;

/** Admins vouch for the address, so it counts right away. */
export async function addExtraEmail(memberId: string, _: ExtraEmailState, form: FormData): Promise<ExtraEmailState> {
  const { db, profileId } = await requireAdmin();
  if (!UUID.test(memberId)) return { error: "Unknown member." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return { error: "That doesn't look like an email address." };

  const { count } = await db.from("member_emails").select("id", { count: "exact", head: true }).eq("member_profile_id", memberId);
  if ((count ?? 0) >= 3) return { error: "A member can have up to 3 extra emails." };

  const { error } = await db.from("member_emails").insert({
    member_profile_id: memberId,
    email,
    confirmed_at: new Date().toISOString(),
    added_by: profileId,
  });
  if (error) {
    if (error.code === "23505") return { error: "That email is already on a 2CI profile." };
    if (error.code === "42P01") return { error: "Extra emails need database update 0012 first." };
    return { error: "Couldn't add that email. Try again." };
  }
  revalidatePath(`/members/${memberId}`);
  return { ok: `Added ${email}. Bookings made with it now match.` };
}

export async function removeExtraEmail(memberId: string, emailId: string) {
  const { db } = await requireAdmin();
  if (!UUID.test(memberId) || !UUID.test(emailId)) return;
  await db.from("member_emails").delete().eq("id", emailId).eq("member_profile_id", memberId);
  revalidatePath(`/members/${memberId}`);
}

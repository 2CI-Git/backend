"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin";
import { getInstall } from "@/lib/invites";
import { demoGuestEmail, resendKey, sendEmail } from "@/lib/email";

const UUID = /^[0-9a-f-]{36}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAMPLE_COHORT = "5a000000-0000-0000-0000-0000000000c1";

/**
 * Resets the sample network (the App Review and demo login's world) to its
 * starting state. Touches only sample rows; see migrations 0021 and 0022.
 */
export async function resetSampleNetwork(): Promise<{ error?: string }> {
  const { db, profileId } = await requireAdmin();
  const { error } = await db.rpc("reset_sample_network", { p_source: "portal", p_run_by: profileId });
  if (error) return { error: "The reset didn't run. The database update for it may not be applied yet." };
  revalidatePath("/settings/sample");
  return {};
}

export type GuestState = { ok?: string; error?: string; sentAt?: number };

async function sendGuestInvite(db: SupabaseClient, name: string, email: string, inviterFirst: string): Promise<boolean> {
  const key = resendKey();
  if (!key) return false;
  try {
    await sendEmail(key, { to: email, ...demoGuestEmail(name, email, inviterFirst, await getInstall(db)) });
    return true;
  } catch {
    return false;
  }
}

/**
 * Adds a demo guest: a sample profile with its own login, so a friend can
 * sign in with a code and see only the fictional network. Then emails them.
 */
export async function addDemoGuest(_: GuestState, form: FormData): Promise<GuestState> {
  const { db, name: adminName } = await requireAdmin();
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!name || name.length > 80) return { error: "Add their name." };
  if (!EMAIL.test(email) || email.length > 200) return { error: "That email doesn't look right." };

  const { data: existing } = await db.from("member_profiles").select("id, is_sample").ilike("email", email).maybeSingle();
  if (existing) {
    return {
      error: existing.is_sample
        ? "That email is already a guest."
        : "That email belongs to a member. Guests need an address that isn't on the roster.",
    };
  }

  const { data: profile, error } = await db
    .from("member_profiles")
    .insert({
      name,
      email,
      role: "member",
      cohort_id: SAMPLE_COHORT,
      is_active: true,
      is_sample: true,
      is_demo_guest: true,
    })
    .select("id")
    .single();
  if (error || !profile) {
    return { error: "Couldn't add them. The database update for guests may not be applied yet." };
  }

  // A confirmed login with no email of its own; the database links it to the
  // profile by email. They sign in with "Email me a code".
  const created = await db.auth.admin.createUser({ email, email_confirm: true });
  if (created.error) {
    await db.from("member_profiles").delete().eq("id", profile.id);
    return {
      error: /already|registered|exists/i.test(created.error.message)
        ? "That email already has a 2CI login, so it can't be a guest."
        : "Couldn't create their login. Nothing was saved.",
    };
  }

  const first = adminName.split(" ")[0] || "Mark";
  const sent = await sendGuestInvite(db, name, email, first);
  revalidatePath("/settings/sample");
  return sent
    ? { ok: `${name} is in, and the invite went to ${email}.`, sentAt: Date.now() }
    : {
        ok: `${name} is in, but the invite email didn't send. They can still sign in with ${email} and a code.`,
        sentAt: Date.now(),
      };
}

async function loadGuest(id: string) {
  const { db, name: adminName } = await requireAdmin();
  if (!UUID.test(id)) return null;
  const { data } = await db
    .from("member_profiles")
    .select("id, name, email, user_id")
    .eq("id", id)
    .eq("is_demo_guest", true)
    .eq("is_sample", true)
    .maybeSingle();
  return data ? { db, adminName, guest: data } : null;
}

export async function resendDemoGuestInvite(id: string): Promise<{ ok?: string; error?: string }> {
  const found = await loadGuest(id);
  if (!found) return { error: "Couldn't find that guest." };
  const { db, guest, adminName } = found;
  const sent = await sendGuestInvite(db, guest.name, guest.email, adminName.split(" ")[0] || "Mark");
  return sent ? { ok: `Invite sent again to ${guest.email}.` } : { error: "The invite email didn't send. Try again in a moment." };
}

/** Removes a guest's login and profile. Only ever a demo guest. */
export async function removeDemoGuest(id: string): Promise<{ error?: string }> {
  const found = await loadGuest(id);
  if (!found) return { error: "Couldn't find that guest." };
  const { db, guest } = found;
  if (guest.user_id) {
    const { error } = await db.auth.admin.deleteUser(guest.user_id);
    if (error) return { error: "Couldn't remove their login. Try again." };
  }
  await db.from("member_profiles").delete().eq("id", guest.id).eq("is_demo_guest", true);
  revalidatePath("/settings/sample");
  return {};
}

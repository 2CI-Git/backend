"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, listAuthUsers } from "@/lib/admin";
import { getInstall } from "@/lib/invites";
import { type Install, EmailLimitError, INVITE_UNSENT, memberInviteEmail, resendKey, sendEmail } from "@/lib/email";
import { MAX_CHALLENGES, MAX_GOALS, ROLES, type Role } from "@/lib/types";

export type FormState = { ok?: string; error?: string; fieldErrors?: Record<string, string> };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f-]{36}$/i;

function text(form: FormData, key: string, max = 300) {
  return String(form.get(key) ?? "").trim().slice(0, max);
}

type ProfileInput = {
  values: {
    name: string;
    email: string;
    role: Role;
    title: string;
    company: string;
    city: string;
    state: string;
    profile_headline: string;
    linkedin_url: string;
  };
  cohortIds: string[];
  phone: string;
  hidePhone: boolean;
  challengeIds: string[];
  goalIds: string[];
};

/** Parses and validates the member form. Values go to the database with the
 * secret key, so nothing here is trusted until it passes these checks. */
async function readProfile(form: FormData): Promise<ProfileInput | { fieldErrors: Record<string, string> }> {
  const { db } = await requireAdmin();
  const fieldErrors: Record<string, string> = {};

  const name = text(form, "name", 120);
  const email = text(form, "email", 254).toLowerCase();
  const role = text(form, "role") as Role;
  const cohortIds = [...new Set(form.getAll("cohorts").map(String).filter((v) => UUID.test(v)))];
  let linkedin = text(form, "linkedin_url", 300);

  if (!name) fieldErrors.name = "Add a name.";
  if (!EMAIL.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (!ROLES.includes(role)) fieldErrors.role = "Pick a role.";
  if (cohortIds.length) {
    const { data } = await db.from("cohorts").select("id").in("id", cohortIds).eq("is_sample", false);
    if ((data ?? []).length !== cohortIds.length) fieldErrors.cohorts = "One of those cohorts no longer exists.";
  }
  if (linkedin) {
    if (!/^https?:\/\//i.test(linkedin)) linkedin = `https://${linkedin}`;
    try {
      const host = new URL(linkedin).hostname;
      if (!/(^|\.)linkedin\.com$/i.test(host)) fieldErrors.linkedin_url = "Use a linkedin.com profile link.";
    } catch {
      fieldErrors.linkedin_url = "Use a linkedin.com profile link.";
    }
  }

  const challengeIds = form.getAll("challenges").map(String).filter((v) => UUID.test(v));
  const goalIds = form.getAll("goals").map(String).filter((v) => UUID.test(v));
  if (challengeIds.length > MAX_CHALLENGES) fieldErrors.challenges = `Pick up to ${MAX_CHALLENGES}.`;
  if (goalIds.length > MAX_GOALS) fieldErrors.goals = `Pick up to ${MAX_GOALS}.`;

  if (Object.keys(fieldErrors).length) return { fieldErrors };

  return {
    values: {
      name,
      email,
      role,
      title: text(form, "title", 120),
      company: text(form, "company", 120),
      city: text(form, "city", 80),
      state: text(form, "state", 40),
      profile_headline: text(form, "profile_headline", 200),
      linkedin_url: linkedin,
    },
    cohortIds,
    phone: text(form, "phone", 40),
    hidePhone: form.get("hide_phone") === "on",
    challengeIds,
    goalIds,
  };
}

async function replacePicks(profileId: string, input: ProfileInput) {
  const { db } = await requireAdmin();
  // Cohorts first: set_member_cohorts (migration 0014) also keeps cohort_id on the first one.
  const cohorts = await db.rpc("set_member_cohorts", { p_profile: profileId, p_cohorts: input.cohortIds });
  if (cohorts.error) throw cohorts.error;

  // Remove first, then add, so the pick-limit trigger never sees old + new.
  const del = await Promise.all([
    db.from("member_affinity_labels").delete().eq("member_profile_id", profileId),
    db.from("member_goals").delete().eq("member_profile_id", profileId),
  ]);
  for (const r of del) if (r.error) throw r.error;

  if (input.challengeIds.length) {
    const { error } = await db
      .from("member_affinity_labels")
      .insert(input.challengeIds.map((id) => ({ member_profile_id: profileId, affinity_label_id: id })));
    if (error) throw error;
  }
  if (input.goalIds.length) {
    const { error } = await db
      .from("member_goals")
      .insert(input.goalIds.map((id) => ({ member_profile_id: profileId, goal_id: id })));
    if (error) throw error;
  }

  const { error } = await db
    .from("member_phones")
    .upsert({ member_profile_id: profileId, phone_number: input.phone, hide_phone: input.hidePhone });
  if (error) throw error;
}

function duplicateEmail(error: { code?: string; message?: string } | null) {
  return error?.code === "23505" && /email/i.test(error.message ?? "");
}

export async function createMember(_: FormState, form: FormData): Promise<FormState> {
  const { db } = await requireAdmin();
  const input = await readProfile(form);
  if ("fieldErrors" in input) return { error: "Check the highlighted fields.", fieldErrors: input.fieldErrors };

  // New people stay hidden from members until they're invited (Mark, 4 Dec):
  // inviteMember switches them on.
  const { data, error } = await db
    .from("member_profiles")
    .insert({ ...input.values, is_active: false })
    .select("id")
    .single();
  if (duplicateEmail(error)) {
    return { error: "Someone on the roster already uses that email.", fieldErrors: { email: "Already on the roster." } };
  }
  if (error) return { error: "Couldn't save. Try again in a moment." };

  try {
    await replacePicks(data.id, input);
  } catch {
    return { error: "Saved the profile, but not the cohorts, picks, or phone. Open it and save again." };
  }

  revalidatePath("/members");
  redirect(`/members/${data.id}?saved=1`);
}

export async function updateMember(id: string, _: FormState, form: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const { db } = admin;
  if (!UUID.test(id)) return { error: "Unknown member." };

  const input = await readProfile(form);
  if ("fieldErrors" in input) return { error: "Check the highlighted fields.", fieldErrors: input.fieldErrors };

  const { data: current } = await db.from("member_profiles").select("id, user_id, email, role, city, state").eq("id", id).maybeSingle();
  if (!current) return { error: "This member no longer exists." };

  if (id === admin.profileId && input.values.role !== "admin") {
    return {
      error: "You can't remove your own admin role. Ask another admin to do it, so the portal always has one.",
      fieldErrors: { role: "Ask another admin to change this." },
    };
  }

  // Keep the login email in step with the profile once someone has a login.
  if (current.user_id && current.email.toLowerCase() !== input.values.email) {
    const { error } = await db.auth.admin.updateUserById(current.user_id, {
      email: input.values.email,
      email_confirm: true,
    });
    if (error) {
      return {
        error: "Couldn't change their sign-in email. Another login may already use it.",
        fieldErrors: { email: "Already used by another login." },
      };
    }
  }

  // A new city typed here has no county, so drop the old one and let the
  // database group them by the city instead (migration 0009).
  const moved = current.city !== input.values.city || current.state !== input.values.state;
  const values = moved ? { ...input.values, county: "" } : input.values;

  const { error } = await db.from("member_profiles").update(values).eq("id", id);
  if (duplicateEmail(error)) {
    return { error: "Someone on the roster already uses that email.", fieldErrors: { email: "Already on the roster." } };
  }
  if (error) return { error: "Couldn't save. Try again in a moment." };

  try {
    await replacePicks(id, input);
  } catch {
    return { error: "Saved the profile, but not the cohorts, picks, or phone. Try saving again." };
  }

  revalidatePath("/members");
  revalidatePath(`/members/${id}`);
  return { ok: "Saved." };
}

export async function inviteMember(id: string): Promise<FormState> {
  const result = await deliverInvite(id);
  if (result.error) return { error: result.error };
  revalidatePath(`/members/${id}`);
  revalidatePath("/members");
  return { ok: result.ok };
}

/** `stop` means the next person's invite would fail the same way, so a bulk run should end here. */
export type BulkInviteResult = { ok?: string; error?: string; skipped?: boolean; stop?: boolean };

/**
 * One invite in a bulk run. The page calls this once per person, so a long
 * list can't hit the server's time limit and every row reports its own
 * result. `resend` is set for people the page already showed as invited;
 * without it, anyone invited since the page loaded is skipped, not emailed twice.
 */
export async function inviteInBulk(id: string, resend: boolean): Promise<BulkInviteResult> {
  return deliverInvite(id, { resend });
}

/** Refreshes the pages that show who's invited, once a bulk run ends. */
export async function finishBulkInvite() {
  await requireAdmin();
  revalidatePath("/", "layout");
}

async function deliverInvite(id: string, bulk?: { resend: boolean }): Promise<BulkInviteResult> {
  const { db } = await requireAdmin();
  if (!UUID.test(id)) return { error: "Unknown member." };
  if (bulk && !resendKey()) {
    return { error: "Invite emails aren't set up: RESEND_API_KEY is missing in Vercel. Nothing was sent.", stop: true };
  }

  const { data: p } = await db
    .from("member_profiles")
    .select("id, name, email, is_active, user_id")
    .eq("id", id)
    .eq("is_sample", false)
    .maybeSingle();
  if (!p) return { error: "This member no longer exists." };
  // A login that was switched off comes back through Reactivate, not a new invite.
  if (p.user_id && !p.is_active) return { error: "Reactivate this member instead of inviting them again." };

  if (p.user_id) {
    const { data } = await db.auth.admin.getUserById(p.user_id);
    if (data.user?.last_sign_in_at) return { error: "They've already joined. No invite needed.", skipped: true };
    if (bulk && !bulk.resend && data.user && !data.user.app_metadata?.[INVITE_UNSENT]) {
      return { error: "Already invited since you opened this page. Not sent again.", skipped: true };
    }
  }

  // Read before anything changes, so an invite never goes out with the wrong app link.
  const install = await getInstall(db).catch(() => null);
  if (!install) {
    return { error: "Couldn't read the app link for invites. Nothing was sent. Try again in a moment.", stop: true };
  }

  // Pre-seeded profiles stay hidden until invited. Inviting makes them visible,
  // so a new cohort's members can use the app before the cohort meets.
  if (!p.is_active) {
    const { error } = await db.from("member_profiles").update({ is_active: true }).eq("id", id);
    if (error) return { error: "Couldn't activate their profile. Nothing was sent." };
  }

  // Every invitee gets a login that is already confirmed. Supabase's own
  // invite leaves the login unconfirmed until the invite code is used, and
  // with public signup off an unconfirmed login can't ask for a new code, so
  // anyone who reached the app after the code expired was locked out
  // (Nicholas, 19 Dec 2026).
  const login = await ensureConfirmedLogin(db, id, p.email, p.user_id);
  if ("error" in login) return { error: login.error };

  const sent = await sendMemberInvite(db, p.name, p.email, install, !bulk);
  if (sent !== "ok") return typeof sent === "string" ? { error: sent } : sent;

  // The invite is out, so they count as invited from here on.
  await db.auth.admin.updateUserById(login.userId, { app_metadata: { [INVITE_UNSENT]: null } });

  return { ok: login.existed ? `Invite sent again to ${p.email}.` : `Invite sent to ${p.email}.` };
}

type Db = Awaited<ReturnType<typeof requireAdmin>>["db"];

/** Finds or creates the member's login, confirms it, and links it to the profile. */
async function ensureConfirmedLogin(
  db: Db,
  profileId: string,
  email: string,
  linkedUserId: string | null,
): Promise<{ userId: string; existed: boolean } | { error: string }> {
  let userId = linkedUserId;
  let existed = Boolean(linkedUserId);

  if (!userId) {
    const created = await db.auth.admin.createUser({
      email,
      email_confirm: true,
      // Cleared once the invite email goes out. Until then the portal keeps
      // showing them as not invited, even if the send fails or is cut off.
      app_metadata: { [INVITE_UNSENT]: true },
    });
    if (created.data.user) {
      userId = created.data.user.id;
    } else if (created.error && /already|registered|exists/i.test(created.error.message)) {
      const users = await listAuthUsers(db);
      userId = users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null;
      existed = true;
    }
    if (!userId) return { error: "Couldn't create their login. Nothing was sent." };
  }

  // Logins from the old invite flow may still be unconfirmed.
  const { data: current } = await db.auth.admin.getUserById(userId);
  if (current.user && !current.user.email_confirmed_at) {
    const { error } = await db.auth.admin.updateUserById(userId, { email_confirm: true });
    if (error) return { error: "Couldn't ready their login. Nothing was sent." };
  }

  await db.from("member_profiles").update({ user_id: userId }).eq("id", profileId).is("user_id", null);
  return { userId, existed };
}

/**
 * Emails the invite with a fresh 6-digit code. The code comes from
 * generateLink, so Supabase sends nothing itself and the email is ours
 * (lib/email.ts). Without Resend, falls back to Supabase's sign-in email,
 * which carries a code but no link to the app, so that's reported as a
 * problem for the admin to fix, not a success. Bulk runs turn the fallback
 * off, so a bad moment can't send a whole cohort a bare code.
 */
async function sendMemberInvite(
  db: Db,
  name: string,
  email: string,
  install: Install,
  fallback: boolean,
): Promise<"ok" | string | BulkInviteResult> {
  const redirectTo = process.env.MEMBER_INVITE_REDIRECT_URL || undefined;
  const key = resendKey();

  if (key) {
    const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo } });
    const code = data?.properties?.email_otp;
    const tokenHash = data?.properties?.hashed_token;
    if (!error && code && tokenHash) {
      try {
        await sendEmail(key, { to: email, ...memberInviteEmail(name, email, code, tokenHash, install) });
        return "ok";
      } catch (e) {
        if (!fallback && e instanceof EmailLimitError) {
          return { error: "The email service has hit its sending limit. Try the rest tomorrow.", stop: true };
        }
        // Fall through to Supabase's email.
      }
    }
  }
  if (!fallback) return { error: "The email didn't send. Try them again." };

  const { error } = await db.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });
  if (!error) {
    return `Only a sign-in code went to them, without the link to get the app. Send them this yourself: ${install.url}`;
  }
  if (error.status === 429) return "Too many emails sent to them just now. Try again in a minute.";
  return "Their login is ready, but the invite email didn't send. They can open 2CI and tap Email me a code.";
}

/** Deactivating hides the member from the app and blocks their sign-in.
 * Nothing is deleted, so reactivating restores everything. */
export async function setMemberActive(id: string, active: boolean): Promise<FormState> {
  const admin = await requireAdmin();
  const { db } = admin;
  if (!UUID.test(id)) return { error: "Unknown member." };
  if (id === admin.profileId && !active) return { error: "You can't deactivate yourself." };

  const { data: p } = await db.from("member_profiles").select("user_id").eq("id", id).maybeSingle();
  if (!p) return { error: "This member no longer exists." };

  if (p.user_id) {
    const { error } = await db.auth.admin.updateUserById(p.user_id, {
      ban_duration: active ? "none" : "876000h",
    });
    if (error) return { error: "Couldn't update their sign-in. Nothing was changed." };
  }

  const { error } = await db.from("member_profiles").update({ is_active: active }).eq("id", id);
  if (error) return { error: "Couldn't save. Try again in a moment." };

  revalidatePath(`/members/${id}`);
  revalidatePath("/members");
  revalidatePath("/");
  return { ok: active ? "Reactivated. They can sign in again." : "Deactivated. They can no longer sign in." };
}

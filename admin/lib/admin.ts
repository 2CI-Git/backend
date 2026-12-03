import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/env";
import { sessionClient } from "@/lib/supabase/session";

/*
 * The portal reads and writes with the project's secret key, which bypasses
 * row-level security. That client is private to this module: the only way to
 * get it is requireAdmin(), which first proves the caller is signed in as an
 * active admin. Every page and every server action starts with requireAdmin().
 *
 * Because RLS and column grants don't apply here, validate every value an
 * action writes (roles, cohort ids, statuses) before it reaches the database.
 */

let serviceClient: SupabaseClient | null = null;

function service(): SupabaseClient {
  if (!serviceClient) {
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!key) throw new Error("Missing SUPABASE_SECRET_KEY. See .env.example.");
    serviceClient = createClient(supabaseUrl(), key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return serviceClient;
}

/**
 * The secret-key client for server code that no admin is signed in to: the
 * push sender, which proves itself with PUSH_DRAIN_SECRET instead. Never call
 * this from a page or a server action; those use requireAdmin().
 */
export function systemClient(): SupabaseClient {
  return service();
}

export type Admin = {
  userId: string;
  profileId: string;
  name: string;
  email: string;
  db: SupabaseClient;
};

/** Proves the caller is a signed-in, active admin, or redirects to /login. */
export const requireAdmin = cache(async (): Promise<Admin> => {
  const auth = await sessionClient();
  const { data, error } = await auth.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/login");

  const db = service();
  const { data: profile } = await db
    .from("member_profiles")
    .select("id, name, email, role, is_active")
    .eq("user_id", userId)
    .maybeSingle();

  if (!profile || profile.role !== "admin" || !profile.is_active) {
    redirect("/auth/signout?reason=not-admin");
  }

  return { userId, profileId: profile.id, name: profile.name, email: profile.email, db };
});

/**
 * Sign-in step for the login form, run before a magic link is sent.
 * Returns true only for an active admin profile with this email. If that
 * admin has never signed in, creates their login and links it to the profile,
 * so the very first admin can get in without touching the Supabase dashboard.
 */
export async function prepareAdminSignIn(email: string): Promise<boolean> {
  const db = service();
  const { data: profile } = await db
    .from("member_profiles")
    .select("id, user_id, role, is_active, email")
    .ilike("email", email)
    .maybeSingle();

  if (!profile || profile.role !== "admin" || !profile.is_active) return false;
  if (profile.user_id) return true;

  const created = await db.auth.admin.createUser({ email: profile.email, email_confirm: true });
  let userId = created.data.user?.id;
  if (!userId) {
    // A login with this email may already exist (made outside the portal).
    userId = (await findAuthUserByEmail(email))?.id;
  }
  if (!userId) return false;

  await db.from("member_profiles").update({ user_id: userId }).eq("id", profile.id).is("user_id", null);
  return true;
}

async function findAuthUserByEmail(email: string) {
  const users = await listAuthUsers(service());
  return users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
}

/** All auth users. ~31 people, so one page of 1,000 covers it for years. */
export async function listAuthUsers(db: SupabaseClient) {
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return data.users;
}

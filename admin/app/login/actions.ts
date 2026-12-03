"use server";

import { headers } from "next/headers";
import { prepareAdminSignIn } from "@/lib/admin";
import { sessionClient } from "@/lib/supabase/session";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string; email?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendSignInLink(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) {
    return { status: "error", message: "That doesn't look like an email address.", email };
  }

  // Only admins get a link. Everyone else sees the same confirmation, so the
  // form can't be used to find out who is an admin.
  const sent: LoginState = { status: "sent", email };
  if (!(await prepareAdminSignIn(email))) return sent;

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const supabase = await sessionClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` },
  });

  if (error) {
    const wait = error.status === 429;
    return {
      status: "error",
      email,
      message: wait
        ? "Too many sign-in emails in a short time. Wait a minute, then try again."
        : "We couldn't send the email just now. Try again in a moment.",
    };
  }
  return sent;
}

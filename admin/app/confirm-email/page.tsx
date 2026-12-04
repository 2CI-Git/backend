import type { Metadata } from "next";
import { createHash } from "node:crypto";
import { systemClient } from "@/lib/admin";
import { confirmEmail } from "./actions";

export const metadata: Metadata = { title: "Confirm your email" };

const WEEK = 7 * 24 * 60 * 60 * 1000;

/*
 * The page behind the link in a confirmation email. Opening it changes
 * nothing (mail scanners open links on their own); the member confirms with
 * the button.
 */
export default async function ConfirmEmailPage({ searchParams }: PageProps<"/confirm-email">) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  // Only ever an address this page redirected with; anything else is ignored.
  const done = typeof params.done === "string" && /^[^\s@<>]{1,64}@[^\s@<>]{1,190}$/.test(params.done) ? params.done : "";

  let pending: { email: string; name: string } | null = null;
  if (token) {
    const hash = createHash("sha256").update(token).digest("hex");
    const { data } = await systemClient()
      .from("member_emails")
      .select("email, confirm_sent_at, member:member_profiles!member_emails_member_profile_id_fkey(name)")
      .eq("confirm_token_hash", hash)
      .is("confirmed_at", null)
      .maybeSingle();
    const fresh = data?.confirm_sent_at && new Date(data.confirm_sent_at).getTime() > new Date().getTime() - WEEK;
    if (data && fresh) {
      const member = Array.isArray(data.member) ? data.member[0] : data.member;
      pending = { email: data.email, name: member?.name ?? "" };
    }
  }

  return (
    <main className="login">
      <section className="login-brand">
        <img src="/brand/2ci-wordmark-white.svg" alt="2CI" width={132} height={56} />
        <blockquote>Where the network gets together.</blockquote>
        <p>The Second Circle Institute</p>
      </section>
      <section className="login-form">
        <div className="confirm-card">
          {done ? (
            <>
              <p className="eyebrow">All set</p>
              <h1>Email confirmed</h1>
              <p className="confirm-lede">
                <strong>{done}</strong> now shows on your 2CI profile, and coaching sessions you book with it will appear in the app.
              </p>
              <p className="hint">You can close this page.</p>
            </>
          ) : pending ? (
            <>
              <p className="eyebrow">Your 2CI profile</p>
              <h1>Is this email yours?</h1>
              <p className="confirm-lede">
                {pending.name ? `${pending.name.split(" ")[0]}, confirm` : "Confirm"} that <strong>{pending.email}</strong> belongs to you. Other members will see it on your profile.
              </p>
              <form action={confirmEmail}>
                <input type="hidden" name="token" value={token} />
                <button type="submit" className="btn btn-primary">
                  Confirm my email
                </button>
              </form>
            </>
          ) : (
            <>
              <p className="eyebrow">Link expired</p>
              <h1>This link doesn&rsquo;t work anymore</h1>
              <p className="confirm-lede">It may have been used already, or it&rsquo;s more than 7 days old. To get a new one, open the 2CI app, go to your profile, and tap Resend next to the email.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  "not-admin": "This portal is for 2CI admins. If you should have access, ask a 2CI admin to set your role.",
  "link-expired": "That sign-in link has expired or was already used. Request a new one below.",
  "google-denied": "That Google account isn't a 2CI admin. Pick the Google account for your admin email, or get a link by email.",
  "google-failed": "Google sign-in didn't start. Try again, or get a link by email.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { reason } = await searchParams;
  const notice = typeof reason === "string" ? NOTICES[reason] : undefined;

  return (
    <main className="login">
      <section className="login-brand">
        <img src="/brand/2ci-wordmark-white.svg" alt="2CI" width={132} height={56} />
        <blockquote>Your members, cohorts, and conversations, in one place.</blockquote>
        <p>The Second Circle Institute</p>
      </section>
      <section className="login-form">
        <LoginForm notice={notice} />
      </section>
    </main>
  );
}

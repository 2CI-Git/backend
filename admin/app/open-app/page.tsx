import type { Metadata } from "next";
import { headers } from "next/headers";
import { OpenInApp } from "./open-in-app";

export const metadata: Metadata = {
  title: "Sign in to 2CI",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/*
 * The page behind the button in the app's sign-in email. Opening it uses
 * nothing up (mail scanners and computers open links on their own): it only
 * hands the token hash to the iPhone app, which verifies it. So a click on a
 * computer leaves both the button and the 6-digit code working.
 */
export default async function OpenAppPage({ searchParams }: PageProps<"/open-app">) {
  const params = await searchParams;
  const tokenHash = typeof params.token_hash === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(params.token_hash) ? params.token_hash : "";
  const type = params.type === "invite" || params.type === "magiclink" ? params.type : "email";
  const ua = (await headers()).get("user-agent") ?? "";
  const onIPhone = /iPhone|iPod/.test(ua);

  const appLink = tokenHash
    ? `twoci://auth-callback?token_hash=${encodeURIComponent(tokenHash)}&type=${type}`
    : "";

  return (
    <main className="login">
      <section className="login-brand">
        <img src="/brand/2ci-wordmark-white.svg" alt="2CI" width={132} height={56} />
        <blockquote>Where the network gets together.</blockquote>
        <p>The Second Circle Institute</p>
      </section>
      <section className="login-form">
        <div className="confirm-card">
          {!appLink ? (
            <>
              <p className="eyebrow">Link incomplete</p>
              <h1>This link is missing a piece</h1>
              <p className="confirm-lede">
                Open the 2CI app on your iPhone and type the 6-digit code from your email instead. If the code has expired, the app can send you a new one.
              </p>
            </>
          ) : onIPhone ? (
            <>
              <p className="eyebrow">Almost in</p>
              <h1>Opening 2CI</h1>
              <p className="confirm-lede">If the app doesn&rsquo;t open on its own, tap below.</p>
              <OpenInApp href={appLink} />
              <p className="hint">Nothing happening? Type the 6-digit code from your email in the app instead.</p>
            </>
          ) : (
            <>
              <p className="eyebrow">Almost in</p>
              <h1>Finish on your iPhone</h1>
              <p className="confirm-lede">
                2CI lives on your iPhone. Open the app and type the <strong>6-digit code</strong> from the same email. Opening this page didn&rsquo;t use it up, so it still works.
              </p>
              <p className="hint">You can close this page.</p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

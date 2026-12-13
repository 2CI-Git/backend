import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return (
    <>
      <p className="eyebrow">2CI app</p>
      <h1>Support</h1>
      <p className="doc-lede">
        The 2CI app is the private home of The Second Circle Institute network. If something isn&rsquo;t working, or
        you have a question, we&rsquo;re glad to help.
      </p>

      <h2>Get in touch</h2>
      <p>
        Email <a href="mailto:hello@the2ci.com">hello@the2ci.com</a>. A real person reads every message, and we
        usually reply within one business day.
      </p>
      <p>
        Inside the app, open <strong>You</strong>, tap the gear, and choose <strong>Send feedback</strong>, or shake your phone on any tab.
        Your message reaches us with the screen you were on, so you don&rsquo;t have to explain where you were.
      </p>

      <h2>Common questions</h2>
      <h3>How do I get into the app?</h3>
      <p>
        2CI is invite-only. Members and Council are invited when they join a cohort. Sign in with the email address
        2CI has on file for you, and we&rsquo;ll email you a 6-digit code to type in. You can also tap the link in
        that email on your iPhone. If the email doesn&rsquo;t arrive, check your spam folder, then email us.
      </p>
      <h3>I&rsquo;m not getting notifications.</h3>
      <p>
        On your iPhone, open <strong>Settings → Notifications → 2CI</strong> and turn on Allow Notifications, then
        open the app once. In the app, open <strong>You</strong> and tap the gear to choose which notifications you get.
      </p>
      <h3>How do I change my profile or hide my phone number?</h3>
      <p>
        Open <strong>You</strong> and tap <strong>Edit</strong>. You can update your details and photo, and choose whether other
        members can see your phone number.
      </p>
      <h3>How do I delete my account?</h3>
      <p>
        Open <strong>You</strong>, tap the gear, and choose <strong>Ask to delete my account</strong>. We delete your account and everything tied to it
        within 7 days, and email you when it&rsquo;s done. Read more in our <Link href="/privacy">privacy policy</Link>.
      </p>
    </>
  );
}

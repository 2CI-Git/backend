import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <>
      <p className="eyebrow">2CI app</p>
      <h1>Privacy policy</h1>
      <p className="doc-date">Last updated December 29, 2026</p>
      <p className="doc-lede">
        The 2CI app is a private, invite-only space for members of The Second Circle Institute network. It is run by
        OtterBear Enterprises (&ldquo;2CI,&rdquo; &ldquo;we&rdquo;). This policy explains what the app collects, why,
        who can see it, and how to have it removed. We don&rsquo;t sell your information, show ads, or track you
        across other apps or websites.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your profile:</strong> your name, email address, title, company, city, photo, phone number,
          cohort, and the challenges and goals you pick. Most of this comes from 2CI&rsquo;s own records when you
          join; you can change it in the app. If you choose to use your LinkedIn photo, we receive your LinkedIn
          profile photo and nothing else from LinkedIn.
        </li>
        <li>
          <strong>Extra email addresses</strong> you add and confirm, used only to match bookings you make with
          Mark to your profile.
        </li>
        <li>
          <strong>What you share:</strong> posts, replies, reactions, event responses (going or can&rsquo;t make it), and your
          answers when we ask which times work for a get-together.
        </li>
        <li>
          <strong>Coaching sessions:</strong> when you book time with Mark through Calendly, we receive the time and
          status of your booking, and when you made it, so the app can show it to you and we can see whether
          reminders help.
        </li>
        <li>
          <strong>Notifications:</strong> a token from Apple that lets us send notifications to your phone, and the
          notification choices you make in Settings.
        </li>
        <li>
          <strong>Activity:</strong> the days you use the app, and daily counts of how many posts you opened, how
          many profiles you viewed, and whether you edited your profile. We also count notification opens, and
          how many reminders were followed by a booking or an answer, in total and not by person. We use these to see how
          active the network is. We don&rsquo;t record which posts you read or whose profiles you open.
        </li>
        <li>
          <strong>Feedback you send:</strong> your message, the screen you were on, and your app version, iOS
          version, and phone model.
        </li>
        <li>
          <strong>Referrals:</strong> when you share your referral link, we record that you shared it and how (text,
          email, or share sheet), and we count clicks on your link. We don&rsquo;t collect anything about the people
          who click it.
        </li>
      </ul>

      <h2>How we use it</h2>
      <p>
        To run the app for the network: to show your profile to other members, deliver posts and notifications,
        organize events and cohort calls, answer your feedback, and understand how the network is using the app so
        we can make it better. We don&rsquo;t use your information for advertising, and we don&rsquo;t sell or rent
        it to anyone.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>
          <strong>Other members</strong> see your profile, including your email address, and your phone number
          unless you hide it. They see your main feed posts, replies, and reactions, who&rsquo;s going to events they&rsquo;re
          invited to, and who can make each time in a poll they&rsquo;re asked.
        </li>
        <li>
          <strong>Your cohort</strong> sees posts in your cohort&rsquo;s private space. Nobody outside your cohort
          sees them, except 2CI admins.
        </li>
        <li>
          <strong>2CI admins</strong> can see everything in the app, including activity counts, feedback, and
          referral counts, so they can run the network.
        </li>
      </ul>
      <p>
        We use a small number of service providers to run the app, and they handle information only on our behalf:
        Supabase (database and sign-in), Vercel (hosting), Resend (email), Apple (push notifications), Calendly
        (coaching session bookings), and LinkedIn (only if you choose to use your LinkedIn photo).
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your information while you&rsquo;re a member. If you delete your account, we remove your profile,
        posts, replies, and the rest of your information within 7 days. Copies in our providers&rsquo; backups
        expire on their normal schedule.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Edit your profile, photo, and phone visibility at any time in the app.</li>
        <li>Choose which notifications you get in the app&rsquo;s Settings, or turn them off in iPhone Settings.</li>
        <li>
          Delete your account in the app: open <strong>You</strong>, tap the gear, and choose{" "}
          <strong>Ask to delete my account</strong>. We delete it within 7 days and email you when it&rsquo;s done.
        </li>
        <li>
          Ask for a copy of your information, or ask any question about it, at{" "}
          <a href="mailto:hello@the2ci.com">hello@the2ci.com</a>.
        </li>
      </ul>

      <h2>Security</h2>
      <p>
        Information is encrypted in transit and stored with our providers, and access inside the app is limited by
        role, so members see only what&rsquo;s meant for them.
      </p>

      <h2>Children</h2>
      <p>The app is for senior professionals invited into the 2CI network. It isn&rsquo;t meant for anyone under 18.</p>

      <h2>Changes</h2>
      <p>
        If we change this policy in a way that matters, we&rsquo;ll tell members in the app. The date at the top
        shows the latest version.
      </p>

      <h2>Contact</h2>
      <p>
        OtterBear Enterprises, <a href="mailto:hello@the2ci.com">hello@the2ci.com</a>. See also{" "}
        <Link href="/support">Support</Link>.
      </p>
    </>
  );
}

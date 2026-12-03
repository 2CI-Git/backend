# 2CI admin portal

The web portal admins use to run the 2CI network: the roster and roles, invites,
cohorts and dates, the challenge and goal pick lists, post moderation, and weekly
active members. It lives at **admin.the2ci.com** and is deployed on Vercel from
this folder.

Next.js 16 (App Router) on the same Supabase project as the iOS app.

## How access works

- **Sign-in** is an emailed link (no passwords). The login form only sends a link
  to an active profile whose role is `admin`; anyone else sees the same
  "check your inbox" screen and gets no email.
- **First sign-in** for an admin who has never logged in creates their login and
  links it to their profile automatically, so a new admin needs no dashboard work.
- **Every page and every server action** starts with `requireAdmin()`
  (`lib/admin.ts`). It checks the signed-in user is an active admin, then hands
  back a database client that uses the project's secret key. That client is not
  exported any other way.
- Because the secret key bypasses row-level security and column grants, actions
  validate every value they write (roles, cohort ids, statuses, pick limits).
  The pick limits (2 challenges, 3 goals) are also enforced by a database trigger.
- **Deactivating** a member sets `is_active = false` and bans their login, so they
  disappear from the app and cannot sign in. Nothing is deleted; reactivating
  reverses both.

## Invites

"Send invite" calls Supabase `inviteUserByEmail`. The database trigger from
migration 0003 links the new login to the pre-seeded profile by email, and the
portal also sets `member_profiles.user_id` directly. The email's link opens the
iOS app via `MEMBER_INVITE_REDIRECT_URL` (`twoci://auth-callback`).

Emails go out through the project's custom SMTP (Resend). Supabase's built-in
mailer only delivers to the Supabase team, two an hour, so invites need SMTP set.

## Weekly active members

Read from `member_activity` (one row per member per day the app was opened, written
by `touch_last_active()` in the app). The overview shows the rolling seven-day count
and the last eight weeks.

## Environment

Copy `.env.example` to `.env.local` and fill in:

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase > Project Settings > API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase > Project Settings > API Keys (publishable) |
| `SUPABASE_SECRET_KEY` | Supabase > Project Settings > API Keys > Secret keys. Server only. |
| `MEMBER_INVITE_REDIRECT_URL` | `twoci://auth-callback` |

Supabase > Authentication > URL Configuration must allow
`https://admin.the2ci.com/**` (and `http://localhost:3000/**` for local work).

## Running locally

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # type-checks and builds
```

## Vercel

Import the `2CI-Git/backend` repo, set **Root Directory** to `admin`, add the four
environment variables above, and deploy. Then add `admin.the2ci.com` under the
project's Domains and create the CNAME record Vercel shows at GoDaddy.

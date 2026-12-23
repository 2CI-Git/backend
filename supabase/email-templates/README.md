# Supabase email templates

Supabase keeps auth email templates in the dashboard, not in code. These files
are the source; paste them into Authentication > Emails > Templates.

## Magic Link (`magic-link.html`)

Subject: `Sign in to 2CI`

One template serves two senders, split on `{{ .RedirectTo }}`:

- **The iPhone app** (redirect `twoci://auth-callback`): a 6-digit code
  (`{{ .Token }}`) and a button to `admin.the2ci.com/open-app?token_hash=…`.
  That page uses nothing up. It hands the token hash to the app, which
  verifies it with `POST /auth/v1/verify`. So a computer or a company mail
  scanner opening the button first leaves both the button and the code working.
  The app verifies typed codes the same way, with `type: "email"`.
- **The admin portal's email sign-in** (anything else): the standard
  `{{ .ConfirmationURL }}` button, which the portal's PKCE callback needs.

The app expects 6-digit codes (`AuthManager.codeLength` in the iOS repo). Keep
Email OTP Length at 6.

## Invite user (`invite.html`): no longer used

Since 19 Dec 2026 the portal's Invite button doesn't use Supabase's invite.
Supabase's invite leaves the login unconfirmed until the code is used, and
with public signup off an unconfirmed login can't ask for a new code, so an
invitee whose code expired was locked out.

The portal now creates the login already confirmed, takes a fresh code from
`auth.admin.generateLink({ type: "magiclink" })`, and sends its own invite
through Resend (`memberInviteEmail` in `admin/lib/email.ts`, same design as
this file). If the code expires, the member taps "Email me a code" in the app,
which now works. The app link in it, and in the demo guest email, is the
TestFlight public link saved under Settings > Invites in the portal, or the App
Store link when none is saved (`admin/lib/invites.ts`). Without `RESEND_API_KEY` the portal falls back to the Magic
Link email above. This file stays only for reference.

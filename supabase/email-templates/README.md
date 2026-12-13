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

## Invite user (`invite.html`)

Subject: `You're invited to the 2CI app`

Sent when an admin invites a member from the portal (redirect
`twoci://auth-callback`). Two steps: download the app (App Store link,
Apple ID 6842574162), then sign in with the 6-digit code via "Already have a
code?". The secondary button goes to `/open-app?type=invite`, so a laptop or a
mail scanner opening it uses nothing up. The app verifies typed invite codes
with `type: "email"` and the button's hash with `type: "invite"`.

Codes and invite links expire after Email OTP Expiration (Auth settings, at
most 24 hours). After that, re-invite from the portal.

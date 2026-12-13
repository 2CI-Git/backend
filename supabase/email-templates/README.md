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

## Invite (`invite-code-block.html`)

Adds the same 6-digit code to the Invite template, so an invite opened on a
computer still gets the member in: in the app, "Already have a code?".
`type: "email"` accepts invite codes too.

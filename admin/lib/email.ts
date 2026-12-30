import "server-only";

/*
 * Sends one email through Resend's HTTP API, from hello@the2ci.com (the
 * domain Supabase's sign-in emails already use). Needs RESEND_API_KEY in
 * Vercel as a Secret.
 */

const FROM = "The Second Circle Institute <hello@the2ci.com>";

export function resendKey() {
  return process.env.RESEND_API_KEY?.trim() || null;
}

/**
 * Set in a login's app_metadata when the portal creates it for an invite, and
 * cleared once that invite email is sent. While it's there, nobody has
 * actually been invited yet (accessFor in lib/data.ts).
 */
export const INVITE_UNSENT = "invite_unsent";

/** Resend's daily or monthly quota is used up, so the next email would fail too. */
export class EmailLimitError extends Error {}

export async function sendEmail(key: string, message: { to: string; subject: string; text: string; html: string }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
  });
  if (!res.ok) {
    const detail = `Resend ${res.status}: ${(await res.text()).slice(0, 200)}`;
    throw /quota_exceeded/.test(detail) ? new EmailLimitError(detail) : new Error(detail);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The confirmation email for an extra address on a member's profile. */
export function confirmationEmail(name: string, email: string, link: string) {
  const first = name.split(" ")[0] || "there";
  const subject = "Confirm your email for 2CI";
  const text = [
    `Hi ${first},`,
    "",
    `You added ${email} to your 2CI profile. Confirm it's yours and it will show on your profile, and coaching sessions you book with this address will appear in the app.`,
    "",
    `Confirm: ${link}`,
    "",
    "The link works for 7 days. If you didn't add this address, you can ignore this email.",
    "",
    "The Second Circle Institute",
  ].join("\n");
  const html = `<!doctype html>
<html><body style="margin:0;background:#F8F3EA;padding:32px 16px;font-family:Georgia,'Source Serif 4',serif;color:#18233F">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;border:1px solid rgba(24,35,63,0.12)">
<tr><td style="padding:32px 32px 8px;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#70193D">The Second Circle Institute</td></tr>
<tr><td style="padding:8px 32px 0;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:22px;font-weight:700;line-height:1.3">Is ${esc(email)} yours?</td></tr>
<tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.6">Hi ${esc(first)}, you added this address to your 2CI profile. Confirm it and it will show on your profile, and coaching sessions you book with it will appear in the app.</td></tr>
<tr><td style="padding:24px 32px 0"><a href="${esc(link)}" style="display:inline-block;background:#70193D;color:#ffffff;text-decoration:none;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:15px;font-weight:700;padding:14px 24px;border-radius:999px">Confirm my email</a></td></tr>
<tr><td style="padding:24px 32px 32px;font-size:14px;line-height:1.6;color:rgba(24,35,63,0.6)">The link works for 7 days. If you didn't add this address, you can ignore this email.</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}

/** 2CI on the App Store (Apple ID 6842574162). Unlisted: only this link finds it. */
export const APP_STORE_URL = "https://apps.apple.com/app/id6842574162";

/** Where an invite sends people for the app: the App Store, or TestFlight while the app isn't on it. */
export type Install = { url: string; testflight: boolean };

const TESTFLIGHT_NOTE =
  "Tap this on your iPhone. The app comes through TestFlight, Apple’s free app for early releases. If you don’t have TestFlight yet, install it first, then tap this again.";

/** The invite for a demo guest: a friend Mark lets into the sample network. */
export function demoGuestEmail(name: string, email: string, inviterFirst: string, install: Install) {
  const first = name.split(" ")[0] || "there";
  const subject = `${inviterFirst} invited you to try the 2CI app`;
  const steps = [
    install.testflight ? "Get the 2CI app with the button above." : "Get the 2CI app from the App Store with the button above.",
    `Open it, enter ${email}, and tap Email me a code.`,
    "Type the 6-digit code from that email into the app.",
  ];
  const text = [
    `Hi ${first},`,
    "",
    `${inviterFirst} invited you to try 2CI, the private app for The Second Circle Institute network. You'll see a sample network of made-up members, posts, and events, so look around and try anything.`,
    "",
    `Get the app: ${install.url}`,
    ...(install.testflight ? [TESTFLIGHT_NOTE] : []),
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`.replace("with the button above", "with the link above")),
    "",
    "The sample network resets every night, so anything you post is cleared by morning.",
    "",
    "The Second Circle Institute",
  ].join("\n");
  const html = `<!doctype html>
<html><body style="margin:0;background:#F8F3EA;padding:32px 16px;font-family:Georgia,'Source Serif 4',serif;color:#18233F">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;border:1px solid rgba(24,35,63,0.12)">
<tr><td style="padding:32px 32px 8px;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#70193D">The Second Circle Institute</td></tr>
<tr><td style="padding:8px 32px 0;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:22px;font-weight:700;line-height:1.3">${esc(inviterFirst)} invited you to try the 2CI app</td></tr>
<tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.6">Hi ${esc(first)}, 2CI is the private app for The Second Circle Institute network. You&rsquo;ll see a sample network of made-up members, posts, and events, so look around and try anything.</td></tr>
<tr><td style="padding:24px 32px 8px"><a href="${esc(install.url)}" style="display:inline-block;background:#70193D;color:#ffffff;text-decoration:none;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:15px;font-weight:700;padding:14px 24px;border-radius:999px">Get the 2CI app</a></td></tr>
${install.testflight ? `<tr><td style="padding:4px 32px 0;font-size:14px;line-height:1.6;color:rgba(24,35,63,0.6)">${esc(TESTFLIGHT_NOTE)}</td></tr>` : ""}
<tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.6"><ol style="margin:0;padding-left:22px">${steps.map((s) => `<li style="margin:0 0 8px">${esc(s)}</li>`).join("")}</ol></td></tr>
<tr><td style="padding:16px 32px 32px;font-size:14px;line-height:1.6;color:rgba(24,35,63,0.6)">The sample network resets every night, so anything you post is cleared by morning.</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}

/**
 * The invite for a real member, sent by the portal's Invite button. Replaces
 * Supabase's "Invite user" template (supabase/email-templates/invite.html),
 * whose code only worked on a login that couldn't ask for a new one.
 */
export function memberInviteEmail(name: string, email: string, code: string, tokenHash: string, install: Install) {
  const first = name.split(" ")[0] || "there";
  const subject = "You're invited to the 2CI app";
  const openApp = `https://admin.the2ci.com/open-app?token_hash=${encodeURIComponent(tokenHash)}&type=magiclink`;
  const text = [
    `Hi ${first},`,
    "",
    "You're invited to the 2CI app. It's where the network lives between cohorts: the member directory, conversations, and events, all on your iPhone. Two steps and you're in.",
    "",
    `1. Get the app: ${install.url}`,
    ...(install.testflight ? [`   ${TESTFLIGHT_NOTE}`] : []),
    "",
    `2. Open 2CI, enter ${email}, tap Already have a code?, and type: ${code}`,
    "",
    "The code works once and expires after a while. If it has, open 2CI, enter your email, and tap Email me a code for a new one.",
    "",
    "The Second Circle Institute",
  ].join("\n");
  const label = "font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#70193D";
  const html = `<!doctype html>
<html><body style="margin:0;background:#F8F3EA;padding:32px 16px;font-family:Georgia,'Source Serif 4',serif;color:#18233F">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;border:1px solid rgba(24,35,63,0.12)">
<tr><td style="padding:32px 32px 8px;${label}">The Second Circle Institute</td></tr>
<tr><td style="padding:8px 32px 0;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:22px;font-weight:700;line-height:1.3">You&rsquo;re invited to the 2CI&nbsp;app</td></tr>
<tr><td style="padding:12px 32px 0;font-size:16px;line-height:1.6">Hi ${esc(first)}, it&rsquo;s where the network lives between cohorts: the member directory, conversations, and events, all on your iPhone. Two steps and you&rsquo;re in.</td></tr>
<tr><td style="padding:28px 32px 0;${label}">1. Get the app</td></tr>
<tr><td style="padding:12px 32px 0"><a href="${esc(install.url)}" style="display:inline-block;background:#70193D;color:#ffffff;text-decoration:none;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:15px;font-weight:700;padding:14px 24px;border-radius:999px">Download 2CI</a></td></tr>${install.testflight ? `
<tr><td style="padding:10px 32px 0;font-size:14px;line-height:1.6;color:rgba(24,35,63,0.6)">${esc(TESTFLIGHT_NOTE)}</td></tr>` : ""}
<tr><td style="padding:28px 32px 0;${label}">2. Sign in with this code</td></tr>
<tr><td style="padding:12px 32px 0;font-size:16px;line-height:1.6">Open 2CI, enter ${esc(email)}, tap <strong>Already have a code?</strong>, and type:</td></tr>
<tr><td style="padding:14px 32px 0">
<div style="background:#F8F3EA;border-radius:10px;padding:18px 0 18px 0.32em;text-align:center;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:34px;font-weight:700;letter-spacing:0.32em;color:#18233F">${esc(code)}</div>
</td></tr>
<tr><td style="padding:20px 32px 0;font-size:16px;line-height:1.6">Already have the app on this iPhone? Skip the typing.</td></tr>
<tr><td style="padding:12px 32px 0"><a href="${esc(openApp)}" style="display:inline-block;background:#ffffff;color:#70193D;text-decoration:none;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;font-size:15px;font-weight:700;padding:12px 22px;border-radius:999px;border:2px solid #70193D">Open 2CI and sign in</a></td></tr>
<tr><td style="padding:28px 32px 32px;font-size:14px;line-height:1.6;color:rgba(24,35,63,0.6)">The code works once and expires after a while. If it has, open 2CI, enter your email, and tap <strong>Email me a code</strong> for a new one.</td></tr>
</table></td></tr></table>
</body></html>`;
  return { subject, text, html };
}

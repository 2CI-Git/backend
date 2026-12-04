import { createHash, randomBytes } from "node:crypto";
import { systemClient } from "@/lib/admin";
import { isDrainRequest } from "@/lib/push";
import { confirmationEmail, resendKey, sendEmail } from "@/lib/email";

/*
 * POST /api/emails/confirmations
 *
 * Called by the database (pg_net) when a member adds an extra email, with the
 * same shared secret as the push sender. Sends each waiting confirmation link.
 * Only a hash of each link's token is stored.
 */

export const maxDuration = 30;

export async function POST(request: Request) {
  if (!isDrainRequest(request.headers.get("authorization"))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const key = resendKey();
  if (!key) return Response.json({ error: "Email isn't set up yet" }, { status: 503 });

  const db = systemClient();
  const { data: rows, error } = await db
    .from("member_emails")
    .select("id, email, member:member_profiles!member_emails_member_profile_id_fkey(name)")
    .is("confirmed_at", null)
    .is("confirm_sent_at", null)
    .limit(20);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const origin = new URL(request.url).origin;
  let sent = 0;
  for (const row of rows ?? []) {
    const token = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(token).digest("hex");
    // Claim the row first so a second kick can't send it twice.
    const { data: claimed } = await db
      .from("member_emails")
      .update({ confirm_token_hash: hash, confirm_sent_at: new Date().toISOString() })
      .eq("id", row.id)
      .is("confirm_sent_at", null)
      .select("id");
    if (!claimed?.length) continue;
    const member = Array.isArray(row.member) ? row.member[0] : row.member;
    const link = `${origin}/confirm-email?token=${token}`;
    try {
      await sendEmail(key, { to: row.email, ...confirmationEmail(member?.name ?? "", row.email, link) });
      sent += 1;
    } catch (e) {
      console.error("confirmation email failed", e);
      await db.from("member_emails").update({ confirm_token_hash: null, confirm_sent_at: null }).eq("id", row.id);
    }
  }
  return Response.json({ sent });
}

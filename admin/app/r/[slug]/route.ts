import { systemClient } from "@/lib/admin";

/*
 * GET /r/<slug>, served as go.the2ci.com/<slug>
 *
 * A member's referral link. Counts the click, unless it's a link-preview bot
 * (Messages, LinkedIn, Slack and the rest fetch links to draw previews),
 * then sends the friend to the2ci.com. An unknown slug still lands there.
 */

const HOME = "https://the2ci.com/";
const BOT = /bot|crawl|spider|preview|facebookexternalhit|slack|whatsapp|telegram|discord|skype|embedly|quora|pinterest|vkshare|w3c_validator|headless/i;

export async function GET(request: Request, { params }: RouteContext<"/r/[slug]">) {
  const { slug } = await params;
  const target = new URL(HOME);
  target.searchParams.set("utm_source", "2ci-member");
  target.searchParams.set("utm_medium", "referral");

  const agent = request.headers.get("user-agent") ?? "";
  if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug) && agent && !BOT.test(agent) && request.headers.get("purpose") !== "prefetch") {
    try {
      const db = systemClient();
      const { data: link } = await db.from("referral_links").select("member_profile_id").eq("slug", slug).maybeSingle();
      if (link) await db.from("referral_events").insert({ member_profile_id: link.member_profile_id, kind: "clicked" });
    } catch (error) {
      console.error("referral click not counted", error);
    }
  }
  return Response.redirect(target.toString(), 302);
}

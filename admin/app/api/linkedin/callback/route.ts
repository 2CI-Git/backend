import { NextResponse, type NextRequest } from "next/server";
import { systemClient } from "@/lib/admin";

// LinkedIn sends members here after "Use my LinkedIn photo" in the app
// (migration 0016). We swap the code for a token, read their photo URL from
// LinkedIn's userinfo, save the photo as their avatar, and send them back to
// the app. Only the photo is kept.

const REDIRECT_URI = "https://admin.the2ci.com/api/linkedin/callback";
const MAX_BYTES = 5 * 1024 * 1024;

function back(result: "ok" | "cancelled" | "expired" | "nophoto" | "failed") {
  return new NextResponse(null, { status: 302, headers: { Location: `twoci://linkedin?result=${result}` } });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const state = params.get("state") ?? "";
  const code = params.get("code") ?? "";
  if (params.get("error")) return back("cancelled");
  if (!/^[0-9a-f]{64}$/.test(state) || !code) return back("failed");

  const db = systemClient();
  // One use only: claim the code by deleting it.
  const { data: claimed } = await db
    .from("linkedin_photo_requests")
    .delete()
    .eq("state", state)
    .gte("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString())
    .select("member_profile_id")
    .maybeSingle();
  if (!claimed) return back("expired");
  const profileId = claimed.member_profile_id as string;

  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    console.error("[linkedin] LINKEDIN_CLIENT_ID or LINKEDIN_CLIENT_SECRET is not set");
    return back("failed");
  }

  try {
    const tokenResponse = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    if (!tokenResponse.ok) {
      console.error("[linkedin] token exchange failed", tokenResponse.status);
      return back("failed");
    }
    const { access_token: accessToken } = (await tokenResponse.json()) as { access_token?: string };
    if (!accessToken) return back("failed");

    const infoResponse = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoResponse.ok) {
      console.error("[linkedin] userinfo failed", infoResponse.status);
      return back("failed");
    }
    const { picture } = (await infoResponse.json()) as { picture?: string };
    if (!picture || !/^https:\/\/[^/]*licdn\.com\//.test(picture)) return back("nophoto");

    const photo = await fetch(picture);
    const type = photo.headers.get("content-type") ?? "";
    if (!photo.ok || !type.startsWith("image/")) return back("nophoto");
    const bytes = new Uint8Array(await photo.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return back("nophoto");
    // Logged so we can see what size LinkedIn hands out.
    console.info("[linkedin] photo", { bytes: bytes.byteLength, type });

    const path = `${profileId}/avatar.jpg`;
    const upload = await db.storage.from("avatars").upload(path, bytes, { contentType: type, upsert: true, cacheControl: "3600" });
    if (upload.error) throw upload.error;
    const { data: publicUrl } = db.storage.from("avatars").getPublicUrl(path);
    const { error } = await db
      .from("member_profiles")
      .update({ avatar_url: `${publicUrl.publicUrl}?v=${Math.floor(Date.now() / 1000)}` })
      .eq("id", profileId);
    if (error) throw error;
    return back("ok");
  } catch (error) {
    console.error("[linkedin] photo not saved", error);
    return back("failed");
  }
}

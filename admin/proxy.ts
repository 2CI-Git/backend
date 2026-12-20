import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SEEN_COOKIE, SINCE_COOKIE, VISIT_GAP } from "@/lib/visit";

// /api/push/ and /api/calendly/ are called by the database, which proves itself with a shared secret.
const PUBLIC_PATHS = ["/login", "/privacy", "/support", "/auth/", "/api/push/", "/api/calendly/", "/api/emails/", "/confirm-email", "/open-app", "/r/", "/api/linkedin/"];
const REFERRAL_HOME = "https://the2ci.com/";

/**
 * Refreshes the Supabase session cookie on every request and sends anyone
 * without a session to /login. Whether that person is an admin is checked
 * again on the server by requireAdmin() before any data is read or written.
 */
export async function proxy(request: NextRequest) {
  // go.the2ci.com/<slug>: a member's referral link. Counted, then off to the2ci.com.
  const host = (request.headers.get("host") ?? "").toLowerCase();
  if (host.startsWith("go.")) {
    const slug = request.nextUrl.pathname.split("/")[1] ?? "";
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/i.test(slug)) return NextResponse.redirect(REFERRAL_HOME);
    return NextResponse.rewrite(new URL(`/r/${slug.toLowerCase()}`, request.url));
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p));

  if (!signedIn && !isPublic) {
    // Build from the Host header so the redirect keeps the host the browser used.
    const host = request.headers.get("host") ?? request.nextUrl.host;
    const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");
    return NextResponse.redirect(`${proto}://${host}/login`);
  }

  if (signedIn && !isPublic) return markVisit(request, response);
  return response;
}

const YEAR = 60 * 60 * 24 * 365;

/** Moves Home's "since you were last here" point when a new visit starts. See lib/visit.ts. */
function markVisit(request: NextRequest, response: NextResponse): NextResponse {
  // Prefetches and server actions aren't visits.
  if (request.method !== "GET" || request.headers.get("next-router-prefetch") || request.headers.get("purpose") === "prefetch") {
    return response;
  }
  const now = Date.now();
  const seen = Date.parse(request.cookies.get(SEEN_COOKIE)?.value ?? "");
  const options = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: YEAR };
  if (Number.isFinite(seen) && now - seen > VISIT_GAP) {
    const since = new Date(seen).toISOString();
    // The page rendering this request reads the new starting point too, so
    // the response is rebuilt from the updated request, keeping any session
    // cookies Supabase just set.
    request.cookies.set(SINCE_COOKIE, since);
    const next = NextResponse.next({ request });
    for (const c of response.cookies.getAll()) next.cookies.set(c);
    response = next;
    response.cookies.set(SINCE_COOKIE, since, options);
  }
  // Only rewrite "last seen" once a minute, to keep responses quiet.
  if (!Number.isFinite(seen) || now - seen > 60_000) response.cookies.set(SEEN_COOKIE, new Date(now).toISOString(), options);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|ico)$).*)"],
};

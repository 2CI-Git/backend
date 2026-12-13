import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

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

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|ico)$).*)"],
};

import type { NextRequest } from "next/server";
import { sessionClient } from "@/lib/supabase/session";

// Relative redirects, so the browser stays on whichever host it used.
const go = (to: string) => new Response(null, { status: 303, headers: { Location: to } });

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    const supabase = await sessionClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return go("/");
  }
  return go("/login?reason=link-expired");
}

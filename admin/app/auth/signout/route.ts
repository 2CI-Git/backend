import type { NextRequest } from "next/server";
import { sessionClient } from "@/lib/supabase/session";

async function signOut(request: NextRequest) {
  const supabase = await sessionClient();
  await supabase.auth.signOut();
  const reason = request.nextUrl.searchParams.get("reason");
  const qs = reason ? `?reason=${encodeURIComponent(reason)}` : "";
  return new Response(null, { status: 303, headers: { Location: `/login${qs}` } });
}

export const GET = signOut;
export const POST = signOut;

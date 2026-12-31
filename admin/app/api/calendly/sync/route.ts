import { systemClient } from "@/lib/admin";
import { isDrainRequest } from "@/lib/push";
import { calendlyToken, syncOneOnOnes } from "@/lib/calendly";

/*
 * POST /api/calendly/sync
 *
 * Called by the database (pg_net) every 15 minutes, and right after a member
 * comes back from booking, with the same shared secret as the push sender.
 * Copies Mark's 1:1s (coaching, and Council meetings) from Calendly into one_on_ones.
 */

export const maxDuration = 30;

export async function POST(request: Request) {
  if (!isDrainRequest(request.headers.get("authorization"))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const token = calendlyToken();
  if (!token) {
    return Response.json({ error: "Calendly isn't connected yet" }, { status: 503 });
  }
  try {
    return Response.json(await syncOneOnOnes(systemClient(), token));
  } catch (error) {
    console.error("calendly sync failed", error);
    return Response.json({ error: "Calendly sync failed" }, { status: 500 });
  }
}

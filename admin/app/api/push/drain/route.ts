import { systemClient } from "@/lib/admin";
import { apnsConfig, drainPushQueue, isDrainRequest } from "@/lib/push";

/*
 * POST /api/push/drain
 *
 * Called by the database (pg_net, from the once-a-minute job and right after
 * a push is queued) with the shared secret. Sends whatever is queued.
 */

export const maxDuration = 30;

export async function POST(request: Request) {
  if (!isDrainRequest(request.headers.get("authorization"))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  const config = apnsConfig();
  if (!config) {
    // Leave everything queued until the Apple key is set.
    return Response.json({ error: "Push isn't configured yet" }, { status: 503 });
  }
  try {
    const summary = await drainPushQueue(systemClient(), config);
    return Response.json(summary);
  } catch (error) {
    console.error("push drain failed", error);
    return Response.json({ error: "Push sending failed" }, { status: 500 });
  }
}

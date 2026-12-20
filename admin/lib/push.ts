import "server-only";
import { connect, constants, type ClientHttp2Session } from "node:http2";
import { createPrivateKey, sign, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * Sends the pushes the database queued in push_outbox (migration 0005).
 *
 * The database decides who gets what: triggers on posts and replies queue a
 * row per recipient, already filtered by role, cohort, and each member's
 * switches in Settings. This module only delivers them through Apple (APNs),
 * using a token-based .p8 key, and records what happened.
 */

type OutboxRow = {
  id: number;
  member_profile_id: string;
  topic:
    | "new_posts"
    | "replies"
    | "cohort_posts"
    | "announcements"
    | "events"
    | "one_on_ones"
    | "event_reminders"
    | "polls"
    | "new_members"
    | "what_you_missed"
    | "council_posts"
    | "reactions";
  title: string;
  body: string;
  post_id: string | null;
  cohort_id: string | null;
  /** Opens this event in the app (0011). */
  event_id: string | null;
  /** Opens this web page instead, e.g. Mark's Calendly for the 1:1 nudge (0011). */
  url: string | null;
  /** Opens this Find a time poll in the app (0018). */
  poll_id: string | null;
  /** Opens this member's profile, e.g. one new member (0019). */
  member_id: string | null;
  /** Apple's urgency level (0019). */
  interruption_level: "passive" | "active" | "time-sensitive";
  /** Buttons on the push: event_rsvp (Going / Can't make it) or event_join (0019). */
  category: "event_rsvp" | "event_join" | null;
  attempts: number;
};

type Device = { token: string; member_profile_id: string; environment: "sandbox" | "production" };

type Config = { keyId: string; teamId: string; privateKey: string; bundleId: string };

export function apnsConfig(): Config | null {
  const keyId = process.env.APNS_KEY_ID?.trim();
  const teamId = process.env.APNS_TEAM_ID?.trim();
  // Vercel keeps line breaks, but a key pasted as one line with \n also works.
  const privateKey = process.env.APNS_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  const bundleId = process.env.APNS_BUNDLE_ID?.trim() || "com.twoci.ios";
  if (!keyId || !teamId || !privateKey) return null;
  return { keyId, teamId, privateKey, bundleId };
}

/** True when the caller sent the shared drain secret. Constant-time compare. */
export function isDrainRequest(authorization: string | null): boolean {
  const secret = process.env.PUSH_DRAIN_SECRET;
  if (!secret || secret.length < 24 || !authorization?.startsWith("Bearer ")) return false;
  const given = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ---------------------------------------------------------------------------
// APNs auth token: an ES256 JWT, reusable for up to an hour. Apple rejects
// tokens refreshed more than once every 20 minutes, so cache for 40.

let cachedJwt: { value: string; at: number; keyId: string } | null = null;

function apnsJwt(config: Config): string {
  const now = Date.now();
  if (cachedJwt && cachedJwt.keyId === config.keyId && now - cachedJwt.at < 40 * 60 * 1000) return cachedJwt.value;
  const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const unsigned = `${b64({ alg: "ES256", kid: config.keyId })}.${b64({ iss: config.teamId, iat: Math.floor(now / 1000) })}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: createPrivateKey(config.privateKey),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  cachedJwt = { value: `${unsigned}.${signature}`, at: now, keyId: config.keyId };
  return cachedJwt.value;
}

const HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;

type SendResult = { ok: true } | { ok: false; status: number; reason: string; permanent: boolean; deadToken: boolean };

function sendOne(
  session: ClientHttp2Session,
  config: Config,
  token: string,
  payload: string,
  collapseId: string | null,
  priority: "5" | "10",
): Promise<SendResult> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {
      [constants.HTTP2_HEADER_METHOD]: "POST",
      [constants.HTTP2_HEADER_PATH]: `/3/device/${token}`,
      authorization: `bearer ${apnsJwt(config)}`,
      "apns-topic": config.bundleId,
      "apns-push-type": "alert",
      "apns-priority": priority,
      "content-type": "application/json",
    };
    if (collapseId) headers["apns-collapse-id"] = collapseId;

    const req = session.request(headers);
    let status = 0;
    let body = "";
    req.setEncoding("utf8");
    req.setTimeout(10_000, () => req.close(constants.NGHTTP2_CANCEL));
    req.on("response", (h) => (status = Number(h[constants.HTTP2_HEADER_STATUS])));
    req.on("data", (chunk) => (body += chunk));
    req.on("error", (e) => resolve({ ok: false, status: 0, reason: e.message, permanent: false, deadToken: false }));
    req.on("close", () => {
      if (status === 200) return resolve({ ok: true });
      let reason = "";
      try {
        reason = (JSON.parse(body) as { reason?: string }).reason ?? "";
      } catch {}
      reason ||= status ? `HTTP ${status}` : "No response";
      const deadToken = status === 410 || ["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"].includes(reason);
      // 4xx other than auth and rate limits won't succeed on retry.
      const permanent = deadToken || (status >= 400 && status < 500 && ![403, 429].includes(status));
      resolve({ ok: false, status, reason, permanent, deadToken });
    });
    req.end(payload);
  });
}

function payloadFor(row: OutboxRow) {
  return JSON.stringify({
    aps: {
      alert: { title: row.title, body: row.body },
      // Passive pushes land quietly: no sound, no screen wake.
      ...(row.interruption_level === "passive" ? {} : { sound: "default" }),
      "thread-id": row.post_id ?? row.event_id ?? row.poll_id ?? row.topic,
      "interruption-level": row.interruption_level ?? "active",
      ...(row.category ? { category: row.category } : {}),
    },
    topic: row.topic,
    post_id: row.post_id,
    cohort_id: row.cohort_id,
    event_id: row.event_id,
    url: row.url,
    poll_id: row.poll_id,
    member_id: row.member_id ?? null,
  });
}

/** Later pushes about the same post or event replace earlier ones on the lock screen. */
function collapseIdFor(row: OutboxRow) {
  const id = row.post_id ?? row.event_id ?? row.poll_id;
  return id ? `${row.topic}-${id}`.slice(0, 64) : null;
}

export type DrainSummary = { claimed: number; delivered: number; failed: number; removedTokens: number };

/**
 * Sends queued pushes until the queue is empty or about 20 seconds pass.
 * Safe to run twice at once: rows are claimed in the database first.
 */
export async function drainPushQueue(db: SupabaseClient, config: Config): Promise<DrainSummary> {
  const summary: DrainSummary = { claimed: 0, delivered: 0, failed: 0, removedTokens: 0 };
  const started = Date.now();
  const sessions = new Map<keyof typeof HOSTS, ClientHttp2Session>();
  const session = (env: keyof typeof HOSTS) => {
    let s = sessions.get(env);
    if (!s || s.closed || s.destroyed) {
      s = connect(HOSTS[env]);
      s.on("error", () => {});
      sessions.set(env, s);
    }
    return s;
  };

  try {
    while (Date.now() - started < 20_000) {
      const { data: rows, error } = await db.rpc("claim_push_batch", { batch_size: 100 });
      if (error) throw error;
      const batch = (rows ?? []) as OutboxRow[];
      if (batch.length === 0) break;
      summary.claimed += batch.length;

      const memberIds = [...new Set(batch.map((r) => r.member_profile_id))];
      const { data: deviceRows, error: devError } = await db
        .from("device_tokens")
        .select("token, member_profile_id, environment")
        .in("member_profile_id", memberIds);
      if (devError) throw devError;
      const devices = (deviceRows ?? []) as Device[];

      const deadTokens = new Set<string>();
      await Promise.all(
        batch.map(async (row) => {
          const mine = devices.filter((d) => d.member_profile_id === row.member_profile_id);
          const payload = payloadFor(row);
          const results = await Promise.all(
            mine.map((d) =>
              sendOne(session(d.environment), config, d.token, payload, collapseIdFor(row), row.interruption_level === "passive" ? "5" : "10"),
            ),
          );
          results.forEach((r, i) => {
            if (!r.ok && r.deadToken) deadTokens.add(mine[i].token);
          });

          const delivered = results.some((r) => r.ok);
          const failures = results.filter((r): r is Extract<SendResult, { ok: false }> => !r.ok);
          const retry = !delivered && failures.some((f) => !f.permanent) && row.attempts < 5;
          const lastError = failures.length ? failures.map((f) => f.reason).join("; ").slice(0, 500) : mine.length ? null : "No registered phone";

          if (delivered) summary.delivered += 1;
          else summary.failed += 1;

          await db
            .from("push_outbox")
            // A retry stays claimed, so the next try waits the database's two minutes.
            .update(retry ? { last_error: lastError } : { sent_at: new Date().toISOString(), last_error: lastError, delivered })
            .eq("id", row.id);
        }),
      );

      if (deadTokens.size > 0) {
        await db.from("device_tokens").delete().in("token", [...deadTokens]);
        summary.removedTokens += deadTokens.size;
      }
      if (batch.length < 100) break;
    }
  } finally {
    for (const s of sessions.values()) s.close();
  }
  return summary;
}

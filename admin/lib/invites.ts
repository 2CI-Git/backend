import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { APP_STORE_URL, type Install } from "@/lib/email";

const KEY = "testflight_url";
const TESTFLIGHT = /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]+$/;

/** The TestFlight public link typed into Settings, tidied, or null if it isn't one. */
export function readTestflightUrl(raw: string): string | null {
  const url = raw.trim().replace(/^(?!https?:\/\/)/i, "https://").replace(/[?#].*$/, "").replace(/\/$/, "");
  return TESTFLIGHT.test(url) ? url : null;
}

/**
 * Where invites send people for the app: the TestFlight link while one is
 * saved in Settings, otherwise the App Store. Throws if the setting can't be
 * read, so an invite never goes out with a link that might not work.
 */
export async function getInstall(db: SupabaseClient): Promise<Install> {
  const { data, error } = await db.from("app_settings").select("value").eq("key", KEY).maybeSingle();
  if (error) throw new Error("Couldn't read the invite link setting.");
  const saved = typeof data?.value === "string" ? readTestflightUrl(data.value) : null;
  return saved ? { url: saved, testflight: true } : { url: APP_STORE_URL, testflight: false };
}

/** Saves the TestFlight link, or clears it so invites use the App Store. */
export async function saveTestflightUrl(db: SupabaseClient, url: string | null): Promise<boolean> {
  const { error } = url
    ? await db.from("app_settings").upsert({ key: KEY, value: url, updated_at: new Date().toISOString() })
    : await db.from("app_settings").delete().eq("key", KEY);
  return !error;
}

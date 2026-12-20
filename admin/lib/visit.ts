/*
 * Home shows what changed "since you were last here". A visit is a run of
 * portal use with no gap longer than VISIT_GAP; when a new visit starts, the
 * time the last one ended becomes Home's starting point. proxy.ts keeps both
 * in cookies on this browser, so nothing new is stored in the database.
 */
export const SEEN_COOKIE = "portal_seen";
export const SINCE_COOKIE = "portal_since";
export const VISIT_GAP = 3 * 60 * 60 * 1000;

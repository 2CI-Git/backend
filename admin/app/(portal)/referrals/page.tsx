import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { ReferralsView, type Row } from "./view";

export const metadata: Metadata = { title: "Referrals" };

const MONTH = 28 * 24 * 60 * 60 * 1000;

export default async function ReferralsPage() {
  const admin = await requireAdmin();
  const { db } = admin;
  const [links, events] = await Promise.all([
    db.from("referral_links").select("slug, member:member_profiles(id, name, avatar_url, is_sample)"),
    db.from("referral_events").select("member_profile_id, kind, channel, created_at").order("created_at", { ascending: false }).limit(5000),
  ]);

  if (links.error) {
    return (
      <>
        <Header />
        <div className="card empty">
          <h3>Almost ready</h3>
          <p>Referrals open up once the database change for referrals (0013) is applied.</p>
        </div>
      </>
    );
  }

  const rows = new Map<string, Row>();
  for (const link of links.data ?? []) {
    const m = Array.isArray(link.member) ? link.member[0] : link.member;
    if (!m || m.is_sample) continue;
    rows.set(m.id, { id: m.id, name: m.name, avatar_url: m.avatar_url, slug: link.slug, texts: 0, emails: 0, other: 0, clicks: 0, lastShared: null });
  }
  const since = new Date(new Date().getTime() - MONTH).toISOString();
  let sharesMonth = 0;
  let clicksMonth = 0;
  const sharersMonth = new Set<string>();
  for (const e of events.data ?? []) {
    const row = rows.get(e.member_profile_id);
    if (!row) continue;
    const recent = e.created_at >= since;
    if (e.kind === "clicked") {
      row.clicks += 1;
      if (recent) clicksMonth += 1;
    } else {
      if (e.channel === "messages") row.texts += 1;
      else if (e.channel === "email") row.emails += 1;
      else row.other += 1;
      row.lastShared ??= e.created_at;
      if (recent) {
        sharesMonth += 1;
        sharersMonth.add(row.id);
      }
    }
  }
  const list = [...rows.values()]
    .filter((r) => r.texts + r.emails + r.other + r.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks || b.texts + b.emails + b.other - (a.texts + a.emails + a.other));

  return <ReferralsView list={list} sharesMonth={sharesMonth} clicksMonth={clicksMonth} sharers={sharersMonth.size} />;
}

export function Header() {
  return (
    <header className="page-head">
      <div>
        <p className="eyebrow">Referrals</p>
        <h1>Who&rsquo;s bringing friends</h1>
      </div>
    </header>
  );
}

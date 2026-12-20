import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { formatWhen } from "@/lib/format";
import { SectionHeader } from "@/components/section-header";
import { SETTINGS_TABS } from "@/components/page-tabs";
import { SETTINGS_TITLE } from "../shared";
import { SampleReset } from "./sample-reset";
import { DemoGuests } from "./demo-guests";

export const metadata: Metadata = { title: "Sample network" };

export default async function SamplePage() {
  const admin = await requireAdmin();
  const [lastReset, guestQuery] = await Promise.all([
    admin.db.from("sample_resets").select("ran_at, source").order("ran_at", { ascending: false }).limit(1).maybeSingle(),
    admin.db
      .from("member_profiles")
      .select("id, name, email, user_id, last_active_at")
      .eq("is_demo_guest", true)
      .eq("is_sample", true)
      .order("created_at"),
  ]);
  // null until migrations 0021 (reset) and 0022 (guests) are applied.
  const sample = lastReset.error ? null : { ranAt: lastReset.data?.ran_at ?? null, source: lastReset.data?.source ?? null };
  const guests = guestQuery.error
    ? null
    : (guestQuery.data ?? []).map((g) => ({ id: g.id, name: g.name, email: g.email, signedIn: !!g.last_active_at }));

  return (
    <>
      <SectionHeader
        eyebrow="Settings"
        title={SETTINGS_TITLE}
        lede="The made-up members that Apple’s reviewer and your guests see. Real members never see them, and never see your guests."
        tabs={SETTINGS_TABS}
        current="sample"
      />

      <div className="card card-pad sample-reset">
        <p className="sample-reset-when">
          {sample === null
            ? "Resets every night at 3 AM ET once the database update is applied."
            : sample.ranAt
              ? `Last reset ${formatWhen(sample.ranAt)}${sample.source === "portal" ? " from here" : ", overnight"}. Resets every night at 3 AM ET.`
              : "Resets every night at 3 AM ET. It hasn’t run yet."}
        </p>
        <SampleReset />
      </div>
      {guests !== null && <DemoGuests guests={guests} />}
    </>
  );
}

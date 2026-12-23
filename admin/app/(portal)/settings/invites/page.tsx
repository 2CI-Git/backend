import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getInstall } from "@/lib/invites";
import { SectionHeader } from "@/components/section-header";
import { SETTINGS_TABS } from "@/components/page-tabs";
import { SETTINGS_TITLE } from "../shared";
import { InviteLinkForm } from "./invite-link-form";

export const metadata: Metadata = { title: "Invites" };

export default async function InvitesPage() {
  const { db } = await requireAdmin();
  const install = await getInstall(db);

  return (
    <>
      <SectionHeader
        eyebrow="Settings"
        title={SETTINGS_TITLE}
        lede="Where invite emails send people to get the app, for members and for sample network guests."
        tabs={SETTINGS_TABS}
        current="invites"
      />
      <section className="card card-pad">
        <p style={{ margin: "0 0 20px" }}>
          Invites are using <strong>{install.testflight ? "TestFlight" : "the App Store"}</strong> right now.
        </p>
        <InviteLinkForm url={install.testflight ? install.url : ""} />
      </section>
    </>
  );
}

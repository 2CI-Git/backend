import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getPickLists } from "@/lib/data";
import { DIRECTORY_THRESHOLD, MAX_CHALLENGES, MAX_GOALS } from "@/lib/types";
import { PickList } from "./pick-list";
import { SectionHeader } from "@/components/section-header";
import { SETTINGS_TABS } from "@/components/page-tabs";
import { SETTINGS_TITLE } from "../shared";

export const metadata: Metadata = { title: "Challenges & goals" };

export default async function LabelsPage() {
  const admin = await requireAdmin();
  const { challenges, goals } = await getPickLists(admin);

  return (
    <>
      <SectionHeader
        eyebrow="Settings"
        title={SETTINGS_TITLE}
        lede="The two pick lists on every profile, in the order members see them. Retiring an option hides it from new picks without taking it off anyone’s profile."
        tabs={SETTINGS_TABS}
        current="labels"
      />

      <section>
        <div className="section-head">
          <div>
            <h2>The hard thing right now</h2>
            <p>
              Members pick up to {MAX_CHALLENGES}. A challenge appears as a directory filter once {DIRECTORY_THRESHOLD}{" "}
              people share it.
            </p>
          </div>
        </div>
        <PickList kind="challenge" items={challenges} />
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Goals</h2>
            <p>Members pick up to {MAX_GOALS}. Goals aren&rsquo;t a directory filter.</p>
          </div>
        </div>
        <PickList kind="goal" items={goals} />
      </section>
    </>
  );
}

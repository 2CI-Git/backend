import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { getPickLists } from "@/lib/data";
import { DIRECTORY_THRESHOLD, MAX_CHALLENGES, MAX_GOALS } from "@/lib/types";
import { PickList } from "./pick-list";

export const metadata: Metadata = { title: "Challenges & goals" };

export default async function LabelsPage() {
  const admin = await requireAdmin();
  const { challenges, goals } = await getPickLists(admin);

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Challenges &amp; goals</p>
          <h1>What members pick</h1>
          <p className="lede">
            The two pick lists on every profile. Order here is the order members see. Retiring an option hides it from
            new picks without taking it off anyone&rsquo;s profile.
          </p>
        </div>
      </header>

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

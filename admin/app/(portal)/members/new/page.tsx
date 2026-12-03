import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getCohorts, getPickLists } from "@/lib/data";
import { MemberForm } from "../member-form";
import { createMember } from "../actions";

export const metadata: Metadata = { title: "Add a member" };

export default async function NewMemberPage() {
  const admin = await requireAdmin();
  const [cohorts, picks] = await Promise.all([getCohorts(admin), getPickLists(admin)]);

  return (
    <>
      <Link href="/members" className="back">
        ← Members
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Members</p>
          <h1>Add a member</h1>
          <p className="lede">
            Fill in what you know. They&rsquo;ll confirm or fix it the first time they open the app, and nothing is
            sent until you press Invite.
          </p>
        </div>
      </header>
      <MemberForm
        action={createMember}
        cohorts={cohorts}
        challenges={picks.challenges}
        goals={picks.goals}
        submitLabel="Add to roster"
      />
    </>
  );
}

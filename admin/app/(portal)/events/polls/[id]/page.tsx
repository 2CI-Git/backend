import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { closesLabel, getPoll, getPollPeople, isClosed, optionLabel } from "@/lib/polls";
import { ConfirmButton } from "@/components/confirm-button";
import { PollResults } from "../results";
import { cancelPoll } from "../actions";

export const metadata: Metadata = { title: "Find a time" };

const PURPOSE: Record<string, string> = { new: "New event", pattern: "Monthly call pattern", move: "New time" };

function nudgedLongAgo(at: string | null, now = Date.now()) {
  return !at || now - new Date(at).getTime() > 20 * 3_600_000;
}

export default async function PollPage({ params, searchParams }: PageProps<"/events/polls/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const sent = (await searchParams).sent === "1";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [poll, people] = await Promise.all([getPoll(admin, id), getPollPeople(admin, id)]);
  if (!poll) notFound();

  const answers = new Map(poll.answers.map((a) => [a.member_profile_id, a]));
  const votes = new Map<string, string[]>();
  for (const o of poll.options) for (const v of o.votes) votes.set(v.member_profile_id, [...(votes.get(v.member_profile_id) ?? []), o.id]);

  const counts = poll.options.map((o) => o.votes.length);
  const top = Math.max(0, ...counts);
  const columns = poll.options.map((o, i) => ({
    id: o.id,
    ...optionLabel(o),
    yes: counts[i],
    best: poll.status === "picked" ? poll.picked_option_id === o.id : top > 0 && counts[i] === top,
    picked: poll.picked_option_id === o.id,
  }));
  const rows = people.map((p) => ({
    id: p.id,
    name: p.name,
    answered: answers.has(p.id),
    none: answers.get(p.id)?.none_work ?? false,
    yes: votes.get(p.id) ?? [],
  }));
  const unanswered = rows.filter((r) => !r.answered).map((r) => r.name.split(" ")[0]);
  const closed = isClosed(poll);
  const open = poll.status === "open";
  const canNudge = nudgedLongAgo(poll.last_nudged_at);
  const picked = poll.options.find((o) => o.id === poll.picked_option_id);

  return (
    <>
      <Link href="/events" className="back">
        ← Events
      </Link>
      <header className="page-head">
        <div>
          <p className="eyebrow">Find a time · {PURPOSE[poll.purpose]}</p>
          <h1>{poll.title}</h1>
          <p className="lede">
            {poll.status === "picked" && picked
              ? `Picked: ${optionLabel(picked).long}.`
              : `${rows.filter((r) => r.answered).length} of ${rows.length} answered · ${closed ? "closed" : "closes"} ${closesLabel(poll.closes_on)}`}
          </p>
        </div>
        {poll.status === "picked" && poll.event_id && (
          <Link href={`/events/${poll.event_id}`} className="btn btn-quiet">
            Open the event
          </Link>
        )}
      </header>

      {sent && (
        <p className="notice notice-ok" role="status" style={{ marginBottom: 20 }}>
          Sent. Everyone asked got one push, and the poll is waiting for them in the app.
        </p>
      )}
      {poll.note && <p className="poll-note">&ldquo;{poll.note}&rdquo;</p>}

      <PollResults pollId={poll.id} columns={columns} rows={rows} open={open} unanswered={unanswered} canNudge={canNudge} />

      {open && (
        <div className="form-actions" style={{ marginTop: 20 }}>
          <ConfirmButton
            action={cancelPoll.bind(null, poll.id)}
            title="Cancel this poll?"
            body="It disappears from the app. Nobody gets a push about it."
            confirmLabel="Cancel the poll"
            className="btn btn-quiet btn-sm"
          >
            Cancel the poll
          </ConfirmButton>
        </div>
      )}
    </>
  );
}

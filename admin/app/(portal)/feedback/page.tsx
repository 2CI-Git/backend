import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { getFeedback, type FeedbackRow } from "@/lib/data";
import { FeedbackList, type FeedbackView } from "./feedback-list";

export const metadata: Metadata = { title: "Feedback" };

const VIEWS = ["open", "done", "all"] as const satisfies readonly FeedbackView[];
type View = FeedbackView;
const VIEW_LABEL: Record<View, string> = { open: "To look at", done: "Done", all: "Everything" };

const inView = (view: View, row: FeedbackRow) =>
  view === "all" || (view === "done" ? row.status === "done" : row.status !== "done");

export default async function FeedbackPage({ searchParams }: PageProps<"/feedback">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const view: View = (VIEWS as readonly string[]).includes(String(params.view)) ? (params.view as View) : "open";
  const feedback = await getFeedback(admin);

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Feedback</p>
          <h1>What members are telling you</h1>
          <p className="lede">
            Notes sent from the app, by menu or by shaking the phone. Members don&rsquo;t see a status or a reply
            here, so answer by email or text, then mark it done.
          </p>
        </div>
      </header>

      {feedback === null ? (
        <div className="card empty">
          <h3>Almost ready</h3>
          <p>Feedback starts arriving once the database change for it is applied.</p>
        </div>
      ) : (
        <div className="card">
          <div className="toolbar" style={{ paddingTop: 12, paddingBottom: 12 }}>
            <nav className="segmented" aria-label="Show">
              {VIEWS.map((v) => (
                <Link key={v} href={v === "open" ? "/feedback" : `/feedback?view=${v}`} aria-current={view === v ? "true" : undefined}>
                  {VIEW_LABEL[v]}
                  <span className="count">{feedback.filter((row) => inView(v, row)).length}</span>
                </Link>
              ))}
            </nav>
          </div>
          <FeedbackList rows={feedback.filter((row) => inView(view, row))} view={view} />
        </div>
      )}
    </>
  );
}

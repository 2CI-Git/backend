import { PageTabs, type Tab } from "@/components/page-tabs";

/**
 * The top of every main page: which section you're in, one headline, a line
 * on what this view is for, the page's main action at the right, and the
 * section's views as tabs underneath. The headline stays put as you switch
 * tabs; only the line under it changes.
 */
export function SectionHeader({
  eyebrow,
  title,
  lede,
  actions,
  tabs,
  current,
}: {
  eyebrow: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  actions?: React.ReactNode;
  tabs?: Tab[];
  current?: string;
}) {
  return (
    <>
      <header className={`page-head${tabs ? " has-tabs" : ""}`}>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {lede && <p className="lede">{lede}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </header>
      {tabs && <PageTabs tabs={tabs} current={current ?? ""} label={eyebrow} />}
    </>
  );
}

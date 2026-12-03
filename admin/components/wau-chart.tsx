import { formatDate } from "@/lib/format";

/**
 * Weekly active members over the last eight weeks. One series, so no legend.
 * Each bar is the count for the seven days ending on that date. Built in
 * HTML rather than a scaled SVG so text stays the same size at every width.
 * Hovering or focusing a bar shows its value; a hidden table carries the same
 * numbers for screen readers.
 */
export function WauChart({ trend, total }: { trend: { weekEnding: string; active: number }[]; total: number }) {
  const max = Math.max(total, ...trend.map((t) => t.active), 1);
  const ticks = [max, Math.round(max / 2), 0];

  return (
    <figure className="wau" aria-label="Weekly active members, last eight weeks">
      <div className="wau-plot" aria-hidden="true">
        {ticks.map((t) => (
          <div key={t} className="wau-grid" style={{ bottom: `${(t / max) * 100}%` }}>
            <span>{t}</span>
          </div>
        ))}
        <div className="wau-bars">
          {trend.map((t, i) => {
            const last = i === trend.length - 1;
            const label = last ? "This week" : formatDate(t.weekEnding, { year: undefined });
            return (
              <div key={t.weekEnding} className={`wau-col${last ? " is-now" : ""}`} tabIndex={0} title={`${label}: ${t.active} active`}>
                <div className="wau-bar" style={{ height: `${(t.active / max) * 100}%` }}>
                  <span className="wau-value">{t.active}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="wau-axis" aria-hidden="true">
        {trend.map((t, i) => (
          <span key={t.weekEnding}>
            {i === trend.length - 1 ? (
              <>
                <span className="wau-long">This week</span>
                <span className="wau-short">Now</span>
              </>
            ) : (
              formatDate(t.weekEnding, { year: undefined })
            )}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Weekly active members by week ending</caption>
        <tbody>
          {trend.map((t) => (
            <tr key={t.weekEnding}>
              <th scope="row">{formatDate(t.weekEnding)}</th>
              <td>{t.active}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

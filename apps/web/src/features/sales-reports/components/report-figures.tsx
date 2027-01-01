import { formatMoney } from "@company/shared";
import { Figure } from "@/components/common/figure";
import { useShell } from "@/hooks/use-shell";
import type { ReportPart } from "./report-links.tsx";
import { ReportLink, CountedDeals } from "./report-links.tsx";

export function ReportFigures({ report, listOf }: ReportPart) {
  const { currency } = useShell().workspace;
  const { won, wonMonthly, lost, share, daysToWin } = report;
  const closed = won.deals + lost;
  const wonDeals = (
    <ReportLink to={listOf({ state: ["won"] })}>
      {won.deals === 1 ? "1 won deal" : `${won.deals.toLocaleString("en")} won deals`}
    </ReportLink>
  );
  return (
    <section aria-label="Won and lost" className="@container">
      <div className="grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-4">
        <Figure
          label="Won once"
          note={<CountedDeals count={won.deals} to={listOf({ state: ["won"] })} />}
        >
          {formatMoney(won.once, currency)}
        </Figure>
        <Figure
          label="Won monthly"
          note={
            won.deals === 0 ? (
              "No new money each month"
            ) : (
              <>
                {wonMonthly.deals} of {wonDeals} {wonMonthly.deals === 1 ? "brings" : "bring"} new
                money each month. Renewals count only what they add.
              </>
            )
          }
        >
          {formatMoney(wonMonthly.monthly, currency)}
        </Figure>
        <Figure
          label="Deals won"
          note={
            closed === 0 ? (
              "None was won or lost"
            ) : (
              <>
                {won.deals} of{" "}
                <ReportLink to={listOf({ state: ["won", "lost"] })}>
                  {closed === 1 ? "1 closed deal" : `${closed} closed deals`}
                </ReportLink>
              </>
            )
          }
        >
          {share === null ? "–" : `${share} %`}
        </Figure>
        <Figure
          label="Days to win"
          note={
            won.deals === 0 ? (
              "Not known yet"
            ) : (
              <>
                {daysToWin === null ? "Not known" : "Half were faster"}. {wonDeals}
              </>
            )
          }
        >
          {daysToWin === null ? "–" : String(daysToWin)}
        </Figure>
      </div>
    </section>
  );
}

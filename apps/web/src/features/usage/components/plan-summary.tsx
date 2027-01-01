import { Figure } from "@/components/common/figure";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { planNameOf } from "@/features/chat/model/pauses";
import { PlanDot } from "@/features/usage/components/plan-chart";
import {
  amountOf,
  formatShare,
  formatTokenCount,
  formatUsed,
  missingPrice,
} from "@/features/usage/model/plan-usage";
import type { PlanMeasure, PlanOverview } from "@/features/usage/model/plan-usage";
import { formatAxis, formatSum } from "@/features/usage/model/spending";

export function PlanSummary({
  overview: { all, plans },
  measure,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
}) {
  const missing = measure === "cost" ? missingPrice(all) : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="text-3xl wrap-anywhere">{formatUsed(measure, all)}</span>
        </CardTitle>
        <CardDescription>
          {measure === "cost"
            ? "What it would cost through the API, not what you pay."
            : "Tokens processed"}
          {missing ? <span className="block">{missing}</span> : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul aria-label="By plan" className="grid gap-4 sm:grid-cols-2">
          {plans.map(({ harness, used }) => (
            <li key={harness} className="grid gap-0.5">
              <span className="flex items-center gap-2">
                <PlanDot harness={harness} />
                {planNameOf(harness)}
                <span className="ml-auto font-medium">{formatUsed(measure, used)}</span>
              </span>
              <span className="text-muted-foreground">
                {[
                  formatShare(amountOf(measure, used), amountOf(measure, all)),
                  measure === "cost" ? formatTokenCount(used.tokens) : formatUsed("cost", used),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const count = (tokens: number) => formatAxis("tokens", tokens);

export function PlanTotals({
  overview: { all, cached, uncached, written, output, saved },
}: {
  overview: PlanOverview;
}) {
  return (
    <section aria-label="Totals" className="@container">
      <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
        <Figure label="Processed tokens">{count(all.tokens)}</Figure>
        <Figure label="Cached input">{count(cached)}</Figure>
        <Figure
          label="Uncached input"
          note={written > 0 ? `${count(written)} of it went into the cache` : null}
        >
          {count(uncached)}
        </Figure>
        <Figure label="Output">{count(output)}</Figure>
        <Figure label="Cache savings">
          {saved === null ? "No known price" : formatSum("usd", saved)}
        </Figure>
      </div>
    </section>
  );
}

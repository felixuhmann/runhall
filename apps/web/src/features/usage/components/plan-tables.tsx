import { TableSection } from "@/components/common/table-section";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { planNameOf } from "@/features/chat/model/pauses";
import { ModelIcon } from "@/features/models/parts/model-icon";
import {
  amountOf,
  formatShare,
  formatStart,
  formatUsed,
  missingPrice,
} from "@/features/usage/model/plan-usage";
import type { PlanMeasure, PlanOverview, Used } from "@/features/usage/model/plan-usage";
import { formatAxis } from "@/features/usage/model/spending";

export function PlanModelTable({
  overview: { all, models },
  measure,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
}) {
  const sorted = models.toSorted(
    (one, other) =>
      amountOf(measure, other.used) - amountOf(measure, one.used) ||
      other.used.tokens - one.used.tokens,
  );
  return (
    <TableSection title="Models">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Tokens</TableHead>
          <TableHead className="text-right">Share</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map(({ harness, model, used }) => (
          <TableRow key={`${harness}/${model}`}>
            <TableCell>
              <span className="flex w-max max-w-40 items-center gap-2 wrap-anywhere whitespace-normal sm:max-w-56">
                <ModelIcon name={model} />
                {model}
              </span>
            </TableCell>
            <Amounts used={used} />
            <TableCell className="text-right">
              <span className="tabular-nums">
                {measure === "cost" && used.tokensWithoutPrice > 0
                  ? null
                  : formatShare(amountOf(measure, used), amountOf(measure, all))}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </TableSection>
  );
}

/** Says all that the bars show. */
export function PlanTimeTable({
  overview: { bars, plans },
  measure,
  isHour,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
  isHour: boolean;
}) {
  return (
    <TableSection
      title={isHour ? "Hours" : "Days"}
      note={isHour ? "Hours without any use are left out." : "Days without any use are left out."}
    >
      <TableHeader>
        <TableRow>
          <TableHead>{isHour ? "Hour" : "Day"}</TableHead>
          {plans.length > 1
            ? plans.map(({ harness }) => (
                <TableHead key={harness} className="text-right whitespace-normal">
                  {planNameOf(harness)}
                </TableHead>
              ))
            : null}
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Tokens</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bars
          .filter(({ all }) => all.tokens > 0)
          .toReversed()
          .map(({ start, all, plans: each }) => (
            <TableRow key={start}>
              <TableCell className="whitespace-normal">{formatStart(start, isHour)}</TableCell>
              {plans.length > 1
                ? each.map(({ harness, used }) => (
                    <TableCell key={harness} className="text-right whitespace-normal">
                      <span className="tabular-nums">
                        {used.tokens > 0 ? formatUsed(measure, used) : null}
                      </span>
                    </TableCell>
                  ))
                : null}
              <Amounts used={all} />
            </TableRow>
          ))}
      </TableBody>
    </TableSection>
  );
}

function Amounts({ used }: { used: Used }) {
  return (
    <>
      <TableCell className="text-right">
        <span className="whitespace-normal tabular-nums">{formatUsed("cost", used)}</span>
        {missingPrice(used) ? (
          <span className="block text-xs whitespace-normal text-muted-foreground">
            {formatAxis("tokens", used.tokensWithoutPrice)} without a price
          </span>
        ) : null}
      </TableCell>
      <TableCell className="text-right">
        <span className="tabular-nums">{formatUsed("tokens", used)}</span>
      </TableCell>
    </>
  );
}

import type { Usage, UsageReport, UsedBudget } from "@company/shared";
import type { ReactNode } from "react";
import { Figure } from "@/components/common/figure";
import { TableSection } from "@/components/common/table-section";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { AgentFace } from "@/features/people/parts/names";
import { UsageChart } from "@/features/usage/components/usage-chart";
import {
  costOf,
  formatMonth,
  formatSum,
  formatTokens,
  withoutPrice,
} from "@/features/usage/model/spending";
import { formatAmount } from "@/lib/format/numbers";

export function MonthSelect({
  months,
  month,
  onChange,
}: {
  months: UsageReport["months"];
  /** Null for the current one. */
  month: string | null;
  /** Null for the current month, so that the address stays right next month. */
  onChange: (month: string | null) => void;
}) {
  const current = months.at(-1)?.month;
  const items = months
    .map((each) => ({ value: each.month, label: formatMonth(each.month) }))
    .toReversed();
  return (
    <Select
      items={items}
      value={month ?? current ?? null}
      onValueChange={(value) => {
        onChange(value === current ? null : value);
      }}
    >
      <SelectTrigger aria-label="Month">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {items.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The month in three numbers, and the months before it. */
export function UsageSummary({ report: { month, months } }: { report: UsageReport }) {
  const usage = months.find((each) => each.month === month)?.usage;
  return (
    <>
      {usage ? (
        <section aria-label={formatMonth(month)} className="@container">
          <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
            <Figure label="Cost" note={withoutPrice(usage)}>
              {costOf(usage) ?? "Unknown"}
            </Figure>
            <Figure label="Tokens in">{formatTokens(usage.tokensIn)}</Figure>
            <Figure label="Tokens out">{formatTokens(usage.tokensOut)}</Figure>
          </div>
        </section>
      ) : null}
      <UsageChart months={months} />
    </>
  );
}

/** The month by agent, provider and model. */
export function UsageSplits({ report }: { report: UsageReport }) {
  const month = formatMonth(report.month);
  return (
    <>
      <UsageTable
        title="Agents"
        month={month}
        rows={report.agents.map(({ agent, usage }) => ({
          key: agent?.id ?? "writing",
          name: agent ? (
            <>
              <AgentFace face={agent.face} />
              {agent.name}
            </>
          ) : (
            "Help with writing"
          ),
          usage,
        }))}
      />
      <UsageTable
        title="Providers"
        month={month}
        rows={report.providers.map(({ id, name, isRemoved, usage }) => ({
          key: id,
          name: (
            <>
              {name}
              {isRemoved ? <Badge variant="secondary">Removed</Badge> : null}
            </>
          ),
          usage,
        }))}
      />
      <UsageTable
        title="Models"
        month={month}
        rows={report.models.map(({ providerId, provider, name, usage }) => ({
          key: `${providerId}/${name}`,
          name: (
            <>
              <ModelIcon name={name} />
              {name} · {provider}
            </>
          ),
          usage,
        }))}
      />
    </>
  );
}

interface UsageRow {
  key: string;
  name: ReactNode;
  usage: Usage;
  /** What stands under `more`. */
  more?: ReactNode;
}

export function UsageTable({
  title,
  month,
  note,
  more,
  rows,
}: {
  title: string;
  /** Such as December 2026. */
  month: string;
  note?: string;
  /** The heading of one more column. */
  more?: string;
  rows: Array<UsageRow>;
}) {
  return (
    <TableSection title={title} {...(note && { note })}>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Tokens in</TableHead>
          <TableHead className="text-right">Tokens out</TableHead>
          {more ? <TableHead>{more}</TableHead> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ key, name, usage, more: cell }) => (
          <TableRow key={key}>
            <TableCell>
              <span className="flex w-max max-w-40 items-center gap-2 wrap-anywhere whitespace-normal sm:max-w-56">
                {name}
              </span>
            </TableCell>
            <TableCell className="text-right">
              <span className="tabular-nums">{costOf(usage)}</span>
              {usage.tokensWithoutPrice > 0 ? (
                <span className="block text-xs text-muted-foreground">{withoutPrice(usage)}</span>
              ) : null}
            </TableCell>
            <TableCell className="text-right">
              <span className="tabular-nums">{formatTokens(usage.tokensIn)}</span>
            </TableCell>
            <TableCell className="text-right">
              <span className="tabular-nums">{formatTokens(usage.tokensOut)}</span>
            </TableCell>
            {more ? <TableCell>{cell}</TableCell> : null}
          </TableRow>
        ))}
        {rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={more ? 5 : 4} className="text-center">
              <span className="text-muted-foreground">Nothing was used in {month}.</span>
            </TableCell>
          </TableRow>
        ) : null}
      </TableBody>
    </TableSection>
  );
}

/** The limit stands as someone entered it, and what is left of it like every other sum. */
export const leftOf = ({ budget: { unit, amount }, used }: UsedBudget) =>
  `${formatSum(unit, Math.max(0, amount - used[unit]))} of ${formatAmount(unit, amount)}`;

export const isUsedUp = ({ budget: { unit, amount }, used }: UsedBudget) => used[unit] >= amount;

/** What is left of a budget, or that there is none. */
export function BudgetLeft({ budget }: { budget: UsedBudget | null }) {
  return budget ? (
    <span className="grid justify-items-start gap-1 tabular-nums">
      {leftOf(budget)} left
      {isUsedUp(budget) ? <Badge variant="destructive">Used up</Badge> : null}
    </span>
  ) : (
    <span className="text-muted-foreground">No limit</span>
  );
}

import { daysOf, namedPeriod, periodInWords, periodName, writeDays } from "@company/shared";
import type { DealSummary, Period, SalesReport } from "@company/shared";
import { CalendarDays, Check, Download, Users } from "lucide-react";
import { useState } from "react";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useOwnerField } from "@/features/customers/parts/filter-fields";
import { DayField } from "@/features/deals/components/closing-fields";
import { download, reportTable } from "@/features/sales-import/model/sales-export";
import { useShell, useToday } from "@/hooks/use-shell";

const OTHER = "other";
const named = namedPeriod.options.map((value) => ({ value, label: periodName[value] }));

export function PeriodSelect({
  period,
  onChange,
}: {
  period: Period;
  onChange: (period: Period) => void;
}) {
  const [isAsking, setIsAsking] = useState(false);
  const isNamed = namedPeriod.safeParse(period).success;
  const periods = [...named, ...(isNamed ? [] : [{ value: period, label: periodInWords(period) }])];
  return (
    <>
      <Select
        items={periods}
        value={period}
        onValueChange={(value) => {
          if (value === OTHER) {
            setIsAsking(true);
          } else if (value !== null) {
            onChange(value);
          }
        }}
      >
        <SelectTrigger aria-label="Period" className="max-w-full">
          <CalendarDays aria-hidden />
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {periods.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={OTHER}>Other days…</SelectItem>
        </SelectContent>
      </Select>
      {isAsking ? (
        <DaysDialog
          period={period}
          onChange={onChange}
          onClose={() => {
            setIsAsking(false);
          }}
        />
      ) : null}
    </>
  );
}

function DaysDialog({
  period,
  onChange,
  onClose,
}: {
  period: Period;
  onChange: (period: Period) => void;
  onClose: () => void;
}) {
  const today = useToday();
  const [days, setDays] = useState(() => daysOf(period, today));
  const [wrong, setWrong] = useState<{ from?: string; to?: string }>({});
  return (
    <FormDialog onClose={onClose}>
      <DialogHeader>
        <DialogTitle>Other days</DialogTitle>
        <DialogDescription>Both days count too.</DialogDescription>
      </DialogHeader>
      <form
        noValidate
        className="grid grid-cols-1 gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          const { from, to } = days;
          if (!from || !to || from > to) {
            setWrong({
              ...(!from && { from: "Enter the first day." }),
              ...(!to && { to: "Enter the last day." }),
              ...(from && to && { to: "This day is before the first." }),
            });
            return;
          }
          onChange(writeDays(days));
          onClose();
        }}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <DayField
            label="First day"
            value={days.from}
            error={wrong.from}
            onChange={(from) => {
              setDays({ ...days, from });
            }}
          />
          <DayField
            label="Last day"
            value={days.to}
            error={wrong.to}
            onChange={(to) => {
              setDays({ ...days, to });
            }}
          />
        </div>
        <DialogFooter>
          <CancelButton isSaving={false} />
          <Button type="submit">
            <Check aria-hidden data-icon="inline-start" />
            Show these days
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}

const EVERYONE = "everyone";
/** Whose deals count. `owner` is as in the filter of deals, and null for everyone. */
export function OwnerSelect({
  deals,
  owner,
  onChange,
}: {
  deals: Array<DealSummary>;
  owner: string | null;
  onChange: (owner: string | null) => void;
}) {
  const { choices, gone } = useOwnerField(deals);
  const owners = [
    { value: EVERYONE, label: "Everyone" },
    ...choices.map(({ value, name }) => ({ value, label: name })),
    ...(owner === null || choices.some(({ value }) => value === owner)
      ? []
      : [{ value: owner, label: gone }]),
  ];
  return (
    <Select
      items={owners}
      value={owner ?? EVERYONE}
      onValueChange={(value) => {
        onChange(value === EVERYONE ? null : value);
      }}
    >
      <SelectTrigger aria-label="Owner" className="max-w-full">
        <Users aria-hidden />
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {owners.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            <span className="wrap-anywhere whitespace-normal">{label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Saves what is shown as a file, which has the days and the owner in its name. */
export function ExportReport({
  report,
  deals,
  owner,
}: {
  report: SalesReport;
  deals: Array<DealSummary>;
  owner: string | null;
}) {
  const { me, workspace } = useShell();
  const { choices, gone } = useOwnerField(deals);
  const { from, to } = report.days;
  const whose =
    owner === "me" ? me.user.name : (choices.find(({ value }) => value === owner)?.name ?? gone);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        const name = `Reports ${from} to ${to}${owner === null ? "" : ` ${whose}`}`;
        download(name, reportTable(report, workspace.currency));
      }}
    >
      <Download aria-hidden data-icon="inline-start" />
      Export
    </Button>
  );
}

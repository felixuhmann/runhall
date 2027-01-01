import { daysOf, namedPeriod, periodInWords, periodName, writeDays } from "@company/shared";
import type { Period } from "@company/shared";
import { CalendarDays, Check } from "lucide-react";
import { useState } from "react";
import { DayField } from "@/components/common/day-field";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { OptionSelect } from "@/components/common/option-select";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SelectItem, SelectSeparator } from "@/components/ui/select";
import { useToday } from "@/hooks/use-shell";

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
      <OptionSelect
        aria-label="Period"
        className="max-w-full"
        icon={<CalendarDays aria-hidden />}
        options={periods}
        value={period}
        onChange={(value) => {
          if (value === OTHER) {
            setIsAsking(true);
          } else {
            onChange(value);
          }
        }}
      >
        <SelectSeparator />
        <SelectItem value={OTHER}>Other days…</SelectItem>
      </OptionSelect>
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

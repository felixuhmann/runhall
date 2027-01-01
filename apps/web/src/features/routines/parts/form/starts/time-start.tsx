import { weekday } from "@company/shared";
import type { Repeated, StartDays, Times } from "@company/shared";
import { Plus, Repeat, X } from "lucide-react";
import { useRef, useState } from "react";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { daysFrom, hourAfter, STEPS, timesOf } from "@/features/routines/model/starts";
import type { StartProps } from "./start-props.ts";
import { StepSelect } from "./step-select.tsx";
import { TimeInput } from "./time-input.tsx";
import { ZoneButton } from "./zone-button.tsx";

/** For a control that someone just added, which stays the same function for as long as it is there. */
const focus = (control: HTMLElement | null) => control?.focus();

/** One that repeats: on which days, and at which times of a day. */
export function TimeStart({
  start,
  kind,
  isPicking,
  onChange,
}: StartProps<"time"> & {
  /** Whether someone picks the weekdays one by one. */
  isPicking: boolean;
}) {
  const { days, times, timeZone } = start;
  const set = (change: Partial<Repeated>) => {
    onChange({ ...start, ...change });
  };
  const [added, setAdded] = useState<number | null>(null);
  const add = useRef<HTMLButtonElement>(null);
  const at = "at" in times ? times.at : [];
  const setAt = (index: number, time: string) => {
    set({ times: { at: at.with(index, time) } });
  };
  return (
    <>
      <div className="flex gap-2">
        {kind}
        {at[0] === undefined ? null : (
          <TimeInput
            label="Time"
            value={at[0]}
            onChange={(time) => {
              setAt(0, time);
            }}
          />
        )}
      </div>
      {at.length > 1 ? (
        <MoreTimes
          at={at}
          added={added}
          onChange={setAt}
          onRemove={(index) => {
            set({ times: { at: at.toSpliced(index, 1) } });
            add.current?.focus();
          }}
        />
      ) : null}
      {"month" in days || isPicking ? (
        <Days
          days={days}
          onChange={(next) => {
            set({ days: next });
          }}
        />
      ) : null}
      {"every" in times ? (
        <Through
          times={times}
          onChange={(next) => {
            set({ times: next });
          }}
        />
      ) : null}
      <div className="flex flex-wrap gap-1">
        {"at" in times ? (
          <Button
            ref={add}
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setAdded(at.length);
              set({ times: { at: [...at, hourAfter(at.at(-1))] } });
            }}
          >
            <Plus aria-hidden data-icon="inline-start" />
            Add a time
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            set({ times: timesOf(times) });
          }}
        >
          <Repeat aria-hidden data-icon="inline-start" />
          {"at" in times ? "Every hour instead" : "Set times instead"}
        </Button>
        <ZoneButton
          value={timeZone}
          onChange={(zone) => {
            set({ timeZone: zone });
          }}
        />
      </div>
    </>
  );
}

/** The times of a day after the first one. */
const MoreTimes = ({
  at,
  added,
  onChange,
  onRemove,
}: {
  at: Array<string>;
  /** The one that someone just added, which gets the focus. */
  added: number | null;
  onChange: (index: number, time: string) => void;
  onRemove: (index: number) => void;
}) => (
  <ul aria-label="More times" className="flex flex-wrap gap-2">
    {at.slice(1).map((time, index) => (
      <li key={index} className="flex items-center">
        <TimeInput
          label={`Time ${index + 2}`}
          value={time}
          focusRef={index + 1 === added ? focus : undefined}
          onChange={(next) => {
            onChange(index + 1, next);
          }}
        />
        <IconButton
          type="button"
          label={`Remove time ${index + 2}`}
          onClick={() => {
            onRemove(index + 1);
          }}
        >
          <X aria-hidden />
        </IconButton>
      </li>
    ))}
  </ul>
);

/** Every so many minutes from one time to another. */
function Through({
  times,
  onChange,
}: {
  times: Extract<Times, { every: number }>;
  onChange: (times: Times) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StepSelect
        value={times.every}
        steps={STEPS}
        onChange={(every) => {
          onChange({ ...times, every });
        }}
      />
      <div className="flex items-center gap-2">
        <TimeInput
          label="From"
          value={times.from}
          onChange={(from) => {
            onChange({ ...times, from });
          }}
        />
        to
        <TimeInput
          label="To"
          value={times.to}
          onChange={(to) => {
            onChange({ ...times, to });
          }}
        />
      </div>
    </div>
  );
}

const MONTH = [...Array.from({ length: 31 }, (_, index) => String(index + 1)), "last"];

function Days({ days, onChange }: { days: StartDays; onChange: (days: StartDays) => void }) {
  const isMonth = "month" in days;
  return (
    <ToggleGroup
      multiple
      aria-label={isMonth ? "Days of the month" : "Weekdays"}
      variant="outline"
      size="sm"
      spacing={1}
      className="flex-wrap"
      value={isMonth ? days.month.map(String) : days.week}
      onValueChange={(chosen) => {
        onChange(daysFrom(isMonth, chosen));
      }}
    >
      {isMonth
        ? MONTH.map((day) => (
            <ToggleGroupItem key={day} value={day} className={day === "last" ? "" : "w-9"}>
              {day === "last" ? "Last day" : day}
            </ToggleGroupItem>
          ))
        : weekday.options.map((day) => (
            <ToggleGroupItem key={day} value={day} aria-label={day}>
              {day.slice(0, 1).toUpperCase() + day.slice(1, 3)}
            </ToggleGroupItem>
          ))}
    </ToggleGroup>
  );
}

import { dayAfter, MOST_STARTS, todayIn } from "@company/shared";
import type { When } from "@company/shared";
import { Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { IconButton } from "@/components/common/icon-button";
import { OptionSelect } from "@/components/common/option-select";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { wordsAboutStart } from "@/features/routines/model/form";
import { firstOf, kindOf, startKinds } from "@/features/routines/model/starts";
import type { StartKind } from "@/features/routines/model/starts";
import { ChangeStartFields } from "@/features/routines/parts/form/starts/change-start";
import type { ToolsToWatch } from "@/features/routines/parts/form/starts/change-start";
import { EventStartFields } from "@/features/routines/parts/form/starts/event-start";
import { OnceStart } from "@/features/routines/parts/form/starts/once-start";
import { TimeStart } from "@/features/routines/parts/form/starts/time-start";

/** Stays the same function for as long as the control is there, so that it gets the focus once. */
const focus = (control: HTMLElement | null) => control?.focus();

/** All starts of a routine, and below them what they mean or why they cannot be. */
export function WhenField({
  tools,
  value,
  timeZone,
  sentence,
  problem,
  onChange,
}: {
  tools: ToolsToWatch;
  value: Array<When>;
  timeZone: string;
  sentence: string | undefined;
  problem: string | undefined;
  onChange: (when: Array<When>) => void;
}) {
  const noteId = useId();
  const add = useRef<HTMLButtonElement>(null);
  // Each start keeps what is open in it when one before it goes away.
  const [keys, setKeys] = useState<Array<number>>([]);
  const [added, setAdded] = useState<number | null>(null);
  const keyAt = (index: number) => keys[index] ?? index;
  const all = value.map((_, index) => keyAt(index));
  const first = (kind: StartKind, from?: When) =>
    firstOf(kind, {
      day: dayAfter(todayIn(timeZone, new Date()), 1),
      timeZone,
      ...(from && { from }),
    });
  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">When to run</FieldLegend>
      <div className="grid gap-2">
        {value.map((start, index) => (
          <div
            key={keyAt(index)}
            role="group"
            aria-label={value.length > 1 ? `Start ${index + 1}` : "Start"}
            className={value.length > 1 ? "flex gap-1 rounded-lg border p-3" : "flex"}
          >
            <StartFields
              tools={tools}
              start={start}
              firstOf={first}
              focusRef={keyAt(index) === added ? focus : undefined}
              note={problem ? noteId : undefined}
              onChange={(next) => {
                onChange(value.with(index, next));
              }}
            />
            {value.length > 1 ? (
              <IconButton
                type="button"
                label={`Remove start ${index + 1}`}
                onClick={() => {
                  setKeys(all.toSpliced(index, 1));
                  onChange(value.toSpliced(index, 1));
                  add.current?.focus();
                }}
              >
                <X aria-hidden />
              </IconButton>
            ) : null}
          </div>
        ))}
        {problem ? <FieldError id={noteId}>{problem}</FieldError> : null}
        <FieldDescription role="status">{problem ? "" : sentence}</FieldDescription>
        <Button
          ref={add}
          type="button"
          variant="ghost"
          size="sm"
          className="justify-self-start"
          disabled={value.length >= MOST_STARTS}
          focusableWhenDisabled
          onClick={() => {
            const key = Math.max(...all) + 1;
            setKeys([...all, key]);
            setAdded(key);
            onChange([...value, first("week")]);
          }}
        >
          <Plus aria-hidden data-icon="inline-start" />
          Add another
        </Button>
      </div>
    </FieldSet>
  );
}

function StartFields({
  tools,
  start,
  firstOf: first,
  focusRef,
  note,
  onChange,
}: {
  tools: ToolsToWatch;
  start: When;
  firstOf: (kind: StartKind, from: When) => When;
  focusRef: ((control: HTMLElement | null) => void) | undefined;
  /** What says what is wrong with all of them together. */
  note: string | undefined;
  onChange: (start: When) => void;
}) {
  const ownNote = useId();
  // Who ticks Monday to Friday one by one still picks them one by one.
  const [isPicking, setIsPicking] = useState(kindOf(start) === "week");
  const problem = wordsAboutStart(start, tools.list);
  const isWeek = isPicking && start.on === "time" && "week" in start.days;
  const kind: ReactNode = (
    <OptionSelect
      ref={focusRef}
      aria-label="How it starts"
      aria-invalid={problem !== undefined || note !== undefined}
      aria-describedby={problem ? ownNote : note}
      className="w-full min-w-0 flex-1"
      options={startKinds}
      value={isWeek ? "week" : kindOf(start)}
      onChange={(next) => {
        setIsPicking(next === "week");
        onChange(first(next, start));
      }}
    />
  );
  const fields = () => {
    switch (start.on) {
      case "time":
        return <TimeStart start={start} kind={kind} isPicking={isWeek} onChange={onChange} />;
      case "once":
        return <OnceStart start={start} kind={kind} onChange={onChange} />;
      case "event":
        return <EventStartFields start={start} kind={kind} onChange={onChange} />;
      case "change":
        return <ChangeStartFields tools={tools} start={start} kind={kind} onChange={onChange} />;
    }
  };
  return (
    <div className="grid min-w-0 flex-1 gap-2">
      {fields()}
      {problem ? <FieldError id={ownNote}>{problem}</FieldError> : null}
    </div>
  );
}

import { issueKey } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import { useId } from "react";
import type { ReactNode } from "react";
import { FormField } from "@/components/common/form-field";
import { StatusIcon } from "@/features/issues/parts/icons";
import { Picker } from "@/features/issues/parts/pickers";
import type { Option } from "@/features/issues/parts/pickers";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useShell } from "@/hooks/use-shell";

export function DayField({
  label,
  value,
  onChange,
  max = "9999-12-31",
  error,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (day: string) => void;
  max?: string;
  error?: string | undefined;
  className?: string;
}) {
  return (
    <div className={className}>
      <FormField label={label} error={error}>
        {(control) => (
          <Input
            {...control}
            type="date"
            value={value}
            min="0001-01-01"
            max={max}
            onChange={({ target }) => {
              onChange(target.value);
            }}
          />
        )}
      </FormField>
    </div>
  );
}

export function CheckField({
  isChecked,
  onChange,
  children,
}: {
  isChecked: boolean;
  onChange: (isChecked: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={isChecked} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id}>{children}</FieldLabel>
    </Field>
  );
}

/** A part of the dialog with a title. */
export const Box = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children?: ReactNode;
}) => (
  <section aria-label={title} className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {aside}
    </div>
    {children}
  </section>
);

/** Asks what happens to each open follow-up of the deal. */
export function FollowUpChoices<Then extends string>({
  followUps,
  options,
  thenOf,
  onChange,
}: {
  followUps: ReadonlyArray<IssueSummary>;
  options: Array<Option<Then>>;
  thenOf: (number: number) => Then;
  onChange: (number: number, then: Then) => void;
}) {
  const { workspace } = useShell();
  return followUps.length === 0 ? null : (
    <Box
      title={followUps.length === 1 ? "1 open follow-up" : `${followUps.length} open follow-ups`}
    >
      <ul className="grid gap-2">
        {followUps.map(({ number, title, status }) => (
          <li key={number} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <StatusIcon status={status} />
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {issueKey(workspace.issuePrefix, number)}
            </span>
            <span title={title} className="min-w-32 flex-1 truncate">
              {title}
            </span>
            <Picker
              label={title}
              options={options}
              value={thenOf(number)}
              onChange={(then) => {
                onChange(number, then);
              }}
            />
          </li>
        ))}
      </ul>
    </Box>
  );
}

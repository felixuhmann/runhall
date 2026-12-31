import type { ComponentProps, ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** One of some options, in a list that opens below its box. All other props go to the box. */
export const OptionSelect = <Value extends string>({
  options,
  value,
  onChange,
  disabled = false,
  placeholder,
  icon,
  isLong = false,
  children,
  ...box
}: {
  /** `name` is what typing finds, for a label that is more than text. */
  options: ReadonlyArray<{ value: Value; label: ReactNode; name?: string }>;
  value: Value | null;
  onChange: (value: Value) => void;
  disabled?: boolean;
  placeholder?: string;
  icon?: ReactNode;
  /** Whether a label may need more than one line in the list. */
  isLong?: boolean;
  /** More entries below the options. */
  children?: ReactNode;
} & Pick<
  ComponentProps<typeof SelectTrigger>,
  "aria-describedby" | "aria-invalid" | "aria-label" | "className" | "id" | "ref"
>) => (
  <Select
    items={options}
    value={value}
    disabled={disabled}
    onValueChange={(next) => {
      if (next !== null) {
        onChange(next);
      }
    }}
  >
    <SelectTrigger {...box}>
      {icon}
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
    <SelectContent alignItemWithTrigger={false}>
      {options.map((option) => (
        <SelectItem key={option.value} value={option.value} label={option.name}>
          {isLong ? (
            <span className="wrap-anywhere whitespace-normal">{option.label}</span>
          ) : (
            option.label
          )}
        </SelectItem>
      ))}
      {children}
    </SelectContent>
  </Select>
);

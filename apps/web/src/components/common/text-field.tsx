import type { ComponentProps } from "react";
import { FormField } from "@/components/common/form-field";
import { Input } from "@/components/ui/input";

/** One line of text with its label, its hint and its error. */
export function TextField({
  label,
  hint,
  error,
  onText,
  ...input
}: Omit<ComponentProps<typeof Input>, "id"> & {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  /** Gets what the box says now. A form of react-hook-form passes its own `onChange` instead. */
  onText?: (text: string) => void;
}) {
  return (
    <FormField label={label} hint={hint} error={error}>
      {(control) => (
        <Input
          {...control}
          autoComplete="off"
          {...(onText && {
            onChange: ({ target }) => {
              onText(target.value);
            },
          })}
          {...input}
        />
      )}
    </FormField>
  );
}

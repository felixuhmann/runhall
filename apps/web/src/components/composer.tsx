import { ArrowUp } from "lucide-react";
import { useId } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { Field, FieldError } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";

/** A message box with its button. Enter sends the form around it. */
export function Composer({
  field,
  label,
  placeholder,
  rows,
  error,
  action,
  isActionSpelledOut = false,
  isPending,
}: {
  field: UseFormRegisterReturn;
  label: string;
  placeholder: string;
  rows: number;
  error: string | undefined;
  /** What the button does. An arrow stands for it unless it is spelled out. */
  action: string;
  isActionSpelledOut?: boolean;
  isPending: boolean;
}) {
  const errorId = useId();
  const icon = isPending ? <Spinner aria-hidden /> : <ArrowUp aria-hidden />;
  return (
    <Field data-invalid={error !== undefined}>
      <InputGroup>
        <InputGroupTextarea
          {...field}
          aria-label={label}
          aria-invalid={error !== undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder={placeholder}
          rows={rows}
          onKeyDown={(event) => {
            // While a word is being composed, Enter picks it.
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!isPending) {
                event.currentTarget.form?.requestSubmit();
              }
            }
          }}
        />
        <InputGroupAddon align="block-end">
          <InputGroupText>Shift + Enter for a new line</InputGroupText>
          <InputGroupButton
            type="submit"
            variant="default"
            size={isActionSpelledOut ? "sm" : "icon-sm"}
            className="ml-auto"
            aria-label={isActionSpelledOut ? undefined : action}
            disabled={isPending}
            focusableWhenDisabled
          >
            {isActionSpelledOut && !isPending ? null : icon}
            {isActionSpelledOut ? action : null}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
}

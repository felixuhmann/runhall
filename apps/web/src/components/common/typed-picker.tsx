import { Check, X } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FormField } from "./form-field.tsx";
import { pickerTrigger } from "./picker.tsx";
import type { PickerProps } from "./picker.tsx";

/** Asks for a value that someone types. `label` is what it is for, and `question` asks for it. */
export function TypedPicker<Value>({
  label,
  question,
  icon,
  action,
  value,
  show,
  start,
  read,
  input,
  isLong = false,
  onChange,
  isPlain = false,
  onOpen,
}: PickerProps<Value | null> & {
  label: string;
  question: string;
  icon: ReactNode;
  action: string;
  show: (value: Value) => string;
  /** The value as someone would type it. */
  start: (value: Value) => string;
  /** The value of what someone typed, or what is wrong with it. */
  read: (text: string) => { value: Value | null } | { problem: string | undefined };
  input: ComponentProps<typeof Input>;
  /** Whether it can take two lines. */
  isLong?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const name = value === null ? "None" : show(value);
  const choose = (next: Value | null) => {
    setIsOpen(false);
    if (next !== seen) {
      onChange(next, seen);
    }
  };
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(value);
          setText(value === null ? "" : start(value));
          setProblem(undefined);
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger render={<Button {...pickerTrigger(label, name, isPlain)} />}>
        {isPlain ? null : icon}
        <span
          title={name}
          className={
            value === null
              ? "text-muted-foreground"
              : isLong
                ? "line-clamp-2 text-left wrap-anywhere whitespace-normal"
                : "tabular-nums"
          }
        >
          {isPlain ? name : `${label}: ${name}`}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start">
        <form
          noValidate
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            // The form around it, whose dialog this stands in, is not sent.
            event.stopPropagation();
            const answer = read(text);
            if ("problem" in answer) {
              setProblem(answer.problem);
            } else {
              choose(answer.value);
            }
          }}
        >
          <FormField label={question} error={problem}>
            {(control) => (
              <Input
                {...control}
                {...input}
                autoComplete="off"
                value={text}
                onChange={({ target }) => {
                  setText(target.value);
                }}
              />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            {seen === null ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  choose(null);
                }}
              >
                <X aria-hidden data-icon="inline-start" />
                Clear
              </Button>
            )}
            <Button type="submit" size="sm">
              <Check aria-hidden data-icon="inline-start" />
              {action}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

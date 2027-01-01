import { useId } from "react";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const kinds = [
  {
    value: "public",
    title: "Public",
    text: "Works with roles of its own, the same for everyone who uses it. People can write in threads together.",
  },
  {
    value: "private",
    title: "Private",
    text: "Works with the access of whoever talks to it. Only you use it until you share it, and nobody sees the threads of someone else.",
  },
] as const;

export function AgentKind({
  value,
  onChange,
}: {
  value: "public" | "private";
  onChange: (kind: "public" | "private") => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldTitle id={id}>Kind</FieldTitle>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={(next) => {
          onChange(next === "private" ? "private" : "public");
        }}
      >
        {kinds.map((kind) => (
          <FieldLabel key={kind.value} htmlFor={`${id}-${kind.value}`}>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>{kind.title}</FieldTitle>
                <FieldDescription>{kind.text}</FieldDescription>
              </FieldContent>
              <RadioGroupItem id={`${id}-${kind.value}`} value={kind.value} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <FieldDescription>The kind cannot be changed later.</FieldDescription>
    </Field>
  );
}

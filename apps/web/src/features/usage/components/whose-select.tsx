import type { Spending as SpendingData } from "@company/shared";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { readWhose, writeWhose } from "@/features/usage/model/spending";
import type { Whose } from "@/features/usage/model/spending";

export function WhoseSelect({
  spending: { people, roles },
  whose,
  onChange,
}: {
  spending: SpendingData;
  whose: Whose;
  onChange: (whose: Whose | null) => void;
}) {
  const everyone = { value: "everyone", label: "Everyone" };
  const groups = [
    { label: "People", kind: "person", entries: people },
    { label: "Roles", kind: "role", entries: roles },
  ] as const;
  const choices = groups.map(({ label, kind, entries }) => ({
    label,
    items: entries
      .map(({ id, name }) => ({ value: writeWhose({ kind, id }), label: name }))
      .toSorted((one, other) => one.label.localeCompare(other.label)),
  }));
  return (
    <Select
      items={[everyone, ...choices.flatMap(({ items }) => items)]}
      value={writeWhose(whose)}
      onValueChange={(value) => {
        onChange(readWhose(value ?? "everyone"));
      }}
    >
      <SelectTrigger aria-label="Person or role" className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectItem value={everyone.value}>{everyone.label}</SelectItem>
        {choices.map(({ label, items }) =>
          items.length > 0 ? (
            <SelectGroup key={label}>
              <SelectLabel>{label}</SelectLabel>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  <span className="wrap-anywhere whitespace-normal">{item.label}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null,
        )}
      </SelectContent>
    </Select>
  );
}

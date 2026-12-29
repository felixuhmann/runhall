import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";

interface Choice {
  value: string;
  name: string;
  icon?: ReactNode;
}
export interface FilterField<Name extends string> {
  field: Name;
  name: string;
  icon: ReactNode;
  choices: Array<Choice>;
  /** What a value is called that is no longer among the choices. */
  gone: string;
}
interface Props<Name extends string> {
  fields: Array<FilterField<Name>>;
  /** The chosen values of each field. */
  values: Record<Name, Array<string>>;
  onChange: (field: Name, values: Array<string>) => void;
}

/** A menu of fields, each with a menu of its values. */
export const FilterChoices = <Name extends string>({ fields, values, onChange }: Props<Name>) => (
  <>
    {fields.map(({ field, name, icon, choices }) => (
      <DropdownMenuSub key={field}>
        <DropdownMenuSubTrigger>
          {icon}
          {name}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-96 max-w-64 overflow-y-auto">
          {choices.map((choice) => (
            <DropdownMenuCheckboxItem
              key={choice.value}
              checked={values[field].includes(choice.value)}
              onCheckedChange={(isOn) => {
                onChange(
                  field,
                  isOn
                    ? [...values[field], choice.value]
                    : values[field].filter((value) => value !== choice.value),
                );
              }}
            >
              {choice.icon}
              <span className="truncate">{choice.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ))}
  </>
);

/** What is chosen in each field, with a way to drop it. */
export const FilterChips = <Name extends string>({ fields, values, onChange }: Props<Name>) => (
  <>
    {fields.flatMap(({ field, name, choices, gone }) =>
      values[field].length > 0 ? (
        <Chip
          key={field}
          words={`${name}: ${values[field]
            .map((value) => choices.find((choice) => choice.value === value)?.name ?? gone)
            .join(", ")}`}
          removes={`Remove filter ${name}`}
          onRemove={() => {
            onChange(field, []);
          }}
        />
      ) : (
        []
      ),
    )}
  </>
);

export function Chip({
  words,
  removes,
  onRemove,
}: {
  words: string;
  removes: string;
  onRemove: () => void;
}) {
  return (
    <Badge variant="secondary" className="max-w-full">
      <span className="truncate">{words}</span>
      <button
        type="button"
        aria-label={removes}
        className="-mr-1 rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onRemove}
      >
        <X aria-hidden className="size-3" />
      </button>
    </Badge>
  );
}

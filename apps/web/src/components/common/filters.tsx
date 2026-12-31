import { cn } from "cn";
import { X, ListFilter } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Words } from "@/components/common/choose";
import { FirstOptions } from "@/components/common/first-options";
import { Hint } from "@/components/common/hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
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
  /** What stands in the box to search them, for a field that can have hundreds. */
  search?: string;
}
interface Props<Name extends string> {
  fields: Array<FilterField<Name>>;
  /** The chosen values of each field. */
  values: Record<Name, Array<string>>;
  onChange: (field: Name, values: Array<string>) => void;
}

/** Values that somebody searches by name. Escape, and to the left without any text, goes back. */
function SearchedChoices({
  name,
  search,
  choices,
  chosen,
  onToggle,
}: {
  name: string;
  search: string;
  choices: Array<Choice>;
  chosen: Array<string>;
  onToggle: (value: string, isOn: boolean) => void;
}) {
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  return (
    <Command
      shouldFilter={false}
      label={name}
      onKeyDown={(event) => {
        // All other keys are for the search, and the menu around it would take them.
        if (event.key !== "Escape" && !(event.key === "ArrowLeft" && text === "")) {
          event.stopPropagation();
        }
      }}
    >
      <CommandInput autoFocus value={text} onValueChange={setText} placeholder={search} />
      <CommandList>
        <CommandEmpty>Nothing has this name.</CommandEmpty>
        <CommandGroup>
          <FirstOptions
            options={choices.filter((choice) => choice.name.toLowerCase().includes(wanted))}
          >
            {(choice) => {
              const isOn = chosen.includes(choice.value);
              return (
                <CommandItem
                  key={choice.value}
                  value={choice.value}
                  aria-checked={isOn}
                  data-checked={isOn}
                  onSelect={() => {
                    onToggle(choice.value, !isOn);
                  }}
                >
                  {choice.icon}
                  <span className="truncate">{choice.name}</span>
                </CommandItem>
              );
            }}
          </FirstOptions>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

/** A menu of fields, each with a menu of its values. */
export const FilterChoices = <Name extends string>({ fields, values, onChange }: Props<Name>) => (
  <>
    {fields.map(({ field, name, icon, choices, search }) => {
      const toggle = (value: string, isOn: boolean) => {
        onChange(
          field,
          isOn ? [...values[field], value] : values[field].filter((each) => each !== value),
        );
      };
      return (
        <DropdownMenuSub key={field}>
          <DropdownMenuSubTrigger>
            {icon}
            {name}
          </DropdownMenuSubTrigger>
          {search ? (
            <DropdownMenuSubContent className="w-64">
              <SearchedChoices
                name={name}
                search={search}
                choices={choices}
                chosen={values[field]}
                onToggle={toggle}
              />
            </DropdownMenuSubContent>
          ) : (
            <DropdownMenuSubContent className="max-h-96 max-w-64 overflow-y-auto">
              {choices.map((choice) => (
                <DropdownMenuCheckboxItem
                  key={choice.value}
                  checked={values[field].includes(choice.value)}
                  onCheckedChange={(isOn) => {
                    toggle(choice.value, isOn);
                  }}
                >
                  {choice.icon}
                  <span className="truncate">{choice.name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          )}
        </DropdownMenuSub>
      );
    })}
  </>
);

/** The button that opens the choices. */
export function FilterMenu({
  opener,
  align = "start",
  children,
}: {
  /** For a screen where F opens it too. */
  opener?: { isOpen: boolean; onOpen: (isOpen: boolean) => void };
  align?: "start" | "end";
  children: ReactNode;
}) {
  const content = (
    <DropdownMenuContent align={align} className="w-48">
      {children}
    </DropdownMenuContent>
  );
  return opener ? (
    <DropdownMenu open={opener.isOpen} onOpenChange={opener.onOpen}>
      <Hint label="Filter" shortcut="F">
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-keyshortcuts="f" />}>
          <ListFilter aria-hidden data-icon="inline-start" />
          <Words>Filter</Words>
        </DropdownMenuTrigger>
      </Hint>
      {content}
    </DropdownMenu>
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        <ListFilter aria-hidden data-icon="inline-start" />
        Filter
      </DropdownMenuTrigger>
      {content}
    </DropdownMenu>
  );
}

/** The chips of what is chosen, and the way to drop all of it. */
export const ActiveFilters = ({
  label,
  className,
  onClear,
  children,
}: {
  label?: string;
  /** Only where it stands. */
  className?: string;
  onClear: () => void;
  children: ReactNode;
}) => (
  <div
    {...(label ? { role: "group", "aria-label": label } : null)}
    className={cn("flex min-w-0 flex-wrap items-center gap-2", className)}
  >
    {children}
    <Button variant="ghost" size="xs" onClick={onClear}>
      <X aria-hidden data-icon="inline-start" />
      Clear filters
    </Button>
  </div>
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
      <Hint label={removes}>
        <button
          type="button"
          aria-label={removes}
          className="-mr-1 rounded-full p-0.5 outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onRemove}
        >
          <X aria-hidden className="size-3" />
        </button>
      </Hint>
    </Badge>
  );
}

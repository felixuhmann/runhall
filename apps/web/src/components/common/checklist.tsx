import type { ComponentProps, ReactNode } from "react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

/** Finds an item by any part of its keywords, never by its value, which is an ID. */
const matches = (_: string, search: string, keywords: Array<string> = []) =>
  keywords.join(" ").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

/** A list to search and tick. */
export function Checklist({
  label,
  placeholder,
  children,
}: {
  label: string;
  placeholder: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border">
      <Command label={label} filter={matches}>
        <CommandInput placeholder={placeholder} />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          {children}
        </CommandList>
      </Command>
    </div>
  );
}

export function ChecklistItem({
  isChecked,
  ...props
}: ComponentProps<typeof CommandItem> & { isChecked: boolean }) {
  return <CommandItem {...props} data-checked={isChecked} aria-checked={isChecked} />;
}

/** The list with this ID added, or without it when it was there. */
export const toggled = (ids: Array<string>, id: string) =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

import type { Member, ReadRole } from "@company/shared";
import { Tag } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { PersonAvatar } from "@/features/people/parts/names";
import {
  Command,
  CommandEmpty,
  CommandGroup,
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

export function PeopleGroup({
  members,
  chosen,
  fixed,
  onToggle,
}: {
  members: Array<Member>;
  chosen: Array<string>;
  /** Why someone is always chosen, or null when that is a choice. */
  fixed?: (member: Member) => string | null;
  onToggle: (userId: string) => void;
}) {
  return (
    <CommandGroup heading="People">
      {members.map((member) => {
        const { userId, name, email } = member;
        const reason = fixed?.(member) ?? null;
        return (
          <ChecklistItem
            key={userId}
            value={userId}
            keywords={[name, email]}
            isChecked={reason !== null || chosen.includes(userId)}
            disabled={reason !== null}
            onSelect={onToggle}
          >
            <PersonAvatar name={name} />
            <span className="grid min-w-0">
              <span className="truncate">{name}</span>
              <span className="truncate text-xs text-muted-foreground">{reason ?? email}</span>
            </span>
          </ChecklistItem>
        );
      })}
    </CommandGroup>
  );
}

export function RolesGroup({
  roles,
  chosen,
  onToggle,
}: {
  roles: Array<ReadRole>;
  chosen: Array<string>;
  onToggle: (roleId: string) => void;
}) {
  return (
    <CommandGroup heading="Roles">
      {roles.map(({ id, name, memberIds }) => (
        <ChecklistItem
          key={id}
          value={id}
          keywords={[name]}
          isChecked={chosen.includes(id)}
          onSelect={onToggle}
        >
          <Tag aria-hidden />
          <span className="truncate">{name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {memberIds.length === 1 ? "1 person" : `${memberIds.length} people`}
          </span>
        </ChecklistItem>
      ))}
    </CommandGroup>
  );
}

/** The list with this ID added, or without it when it was there. */
export const toggled = (ids: Array<string>, id: string) =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

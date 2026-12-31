import type { Member, ReadRole } from "@company/shared";
import { Tag } from "lucide-react";
import { ChecklistItem } from "@/components/common/checklist";
import { CommandGroup } from "@/components/ui/command";
import { PersonAvatar } from "./names.tsx";

export function PeopleGroup<Person extends Pick<Member, "userId" | "name" | "email">>({
  members,
  chosen,
  fixed,
  onToggle,
}: {
  members: Array<Person>;
  chosen: Array<string>;
  /** Why someone is always chosen, or null when that is a choice. */
  fixed?: (member: Person) => string | null;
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

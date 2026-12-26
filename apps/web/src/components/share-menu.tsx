import { can, endpoints } from "@company/shared";
import type { Member, Page, PageAccessInput, People } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, Lock, Plus, Tag } from "lucide-react";
import { useState } from "react";
import { Checklist, ChecklistItem, PeopleGroup, toggled } from "@/components/checklist";
import { ErrorText, Loaded } from "@/components/feedback";
import { RoleDialog } from "@/components/role-dialog";
import { Button } from "@/components/ui/button";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { call, codeOf } from "@/lib/api";
import { explain } from "@/lib/messages";
import { accessInput } from "@/lib/pages";
import { pageQuery, peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

type Selected = Extract<PageAccessInput, { kind: "selected" }>;

/** Sets who can read a page. Each choice applies at once. */
export function ShareMenu({
  page,
  isOpen,
  onOpenChange,
}: {
  page: Page;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const { workspace } = useShell();
  const people = useQuery(peopleQuery(workspace.id));
  return (
    <Popover open={isOpen} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>Share</PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-(--available-width)">
        <Loaded query={people}>{(loaded) => <Readers page={page} people={loaded} />}</Loaded>
      </PopoverContent>
    </Popover>
  );
}

function Readers({ page, people: { members, readRoles } }: { page: Page; people: People }) {
  const { me, workspace } = useShell();
  const client = useQueryClient();
  const [isAddingRole, setIsAddingRole] = useState(false);
  const { queryKey } = pageQuery(workspace.id, page.id);
  // Quick clicks run one after another, and each starts from the answer to the one before.
  const change = useChange(
    workspace.id,
    async (next: (now: PageAccessInput) => PageAccessInput) => {
      const base = accessInput((client.getQueryData(queryKey) ?? page).access);
      const saved = await call(
        endpoints.setPageAccess,
        { workspaceId: workspace.id, pageId: page.id },
        { access: next(base), base },
      );
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, saved);
    },
    `access ${page.id}`,
  );
  const select = (next: (now: Selected) => Partial<Selected>) => {
    change.mutate((now) => {
      const selected: Selected =
        now.kind === "selected" ? now : { kind: "selected", readerIds: [], roleIds: [] };
      return { ...selected, ...next(selected) };
    });
  };
  const toggleRole = (id: string) => {
    select(({ roleIds }) => ({ roleIds: toggled(roleIds, id) }));
  };
  const access = accessInput(page.access);
  const canAddRole = can(workspace.role, "roles.manage");
  const kinds = [
    { value: "everyone", label: `Everyone at ${workspace.name}`, icon: Globe },
    { value: "selected", label: "Selected roles and people", icon: Lock },
  ] as const;
  const fixed = ({ role, userId }: Member) => {
    if (role === "owner") {
      return "Owner, can always read";
    }
    return userId === me.user.id ? "You" : null;
  };
  return (
    <>
      <PopoverHeader>
        <PopoverTitle className="flex items-center justify-between">
          Who can read this page
          {change.isPending ? <Spinner aria-label="Saving" /> : null}
        </PopoverTitle>
        <PopoverDescription>
          Readers can also edit it and open its earlier versions.
        </PopoverDescription>
      </PopoverHeader>
      <Select
        items={kinds}
        value={access.kind}
        onValueChange={(kind) => {
          if (kind === "selected") {
            select((now) => now);
          } else {
            change.mutate(() => ({ kind: "everyone" }));
          }
        }}
      >
        <SelectTrigger aria-label="Who can read this page" className="w-full">
          <SelectValue>
            {(value: PageAccessInput["kind"]) => <Kind {...kinds[value === "everyone" ? 0 : 1]} />}
          </SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {kinds.map((kind) => (
            <SelectItem key={kind.value} value={kind.value}>
              <Kind {...kind} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {access.kind === "selected" ? (
        <Checklist label="Roles and people" placeholder="Find roles and people…">
          {readRoles.length > 0 || canAddRole ? (
            <CommandGroup heading="Roles">
              {readRoles.map(({ id, name, memberIds }) => (
                <ChecklistItem
                  key={id}
                  value={id}
                  keywords={[name]}
                  isChecked={access.roleIds.includes(id)}
                  onSelect={toggleRole}
                >
                  <Tag aria-hidden />
                  <span className="truncate">{name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {memberIds.length === 1 ? "1 person" : `${memberIds.length} people`}
                  </span>
                </ChecklistItem>
              ))}
              {canAddRole ? (
                <CommandItem
                  value="new"
                  keywords={["New role"]}
                  onSelect={() => {
                    setIsAddingRole(true);
                  }}
                >
                  <Plus aria-hidden />
                  New role…
                </CommandItem>
              ) : null}
            </CommandGroup>
          ) : null}
          <PeopleGroup
            members={members}
            chosen={access.readerIds}
            fixed={fixed}
            onToggle={(userId) => {
              select(({ readerIds }) => ({ readerIds: toggled(readerIds, userId) }));
            }}
          />
        </Checklist>
      ) : null}
      {change.error ? (
        <ErrorText>
          {codeOf(change.error) === "changed_elsewhere"
            ? "Someone else just changed this. Check who can read the page now, and choose again."
            : explain(change.error)}
        </ErrorText>
      ) : null}
      <RoleDialog
        isOpen={isAddingRole}
        onOpenChange={setIsAddingRole}
        members={members}
        onSaved={({ id }) => {
          setIsAddingRole(false);
          toggleRole(id);
        }}
      />
    </>
  );
}

function Kind({ icon: Icon, label }: { icon: typeof Globe; label: string }) {
  return (
    <>
      <Icon aria-hidden />
      <span className="truncate">{label}</span>
    </>
  );
}

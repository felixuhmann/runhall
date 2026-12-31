import { endpoints } from "@company/shared";
import type { Member, Page, PageAccessInput, People } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Globe, Lock } from "lucide-react";
import { Checklist, toggled } from "@/components/common/checklist";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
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
import { pageQuery } from "@/features/pages/api/queries";
import { accessInput } from "@/features/pages/model/pages";
import { PeopleGroup, RolesGroup } from "@/features/people/parts/people-group";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

type Selected = Extract<PageAccessInput, { kind: "selected" }>;

/** Sets who can read a page. Each choice applies at once. */
export function VisibilityMenu({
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
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <Eye aria-hidden data-icon="inline-start" />
        Visibility
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-(--available-width)">
        <Loaded query={people}>{(loaded) => <Readers page={page} people={loaded} />}</Loaded>
      </PopoverContent>
    </Popover>
  );
}

function Readers({ page, people: { members, readRoles } }: { page: Page; people: People }) {
  const { me, workspace } = useShell();
  const client = useQueryClient();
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
  const access = accessInput(page.access);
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
          {readRoles.length > 0 ? (
            <RolesGroup
              roles={readRoles}
              chosen={access.roleIds}
              onToggle={(id) => {
                select(({ roleIds }) => ({ roleIds: toggled(roleIds, id) }));
              }}
            />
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

import { can } from "@company/shared";
import type { Member, ReadRole } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { EmptyState, Loaded, NotLoaded } from "@/components/common/feedback";
import { RowMenu } from "@/components/common/row-menu";
import { Screen } from "@/components/common/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { agentsQuery } from "@/features/agents/api/queries";
import { useDeleteRole } from "@/features/workspace/api/mutations";
import { peopleQuery } from "@/features/workspace/api/queries";
import { RoleDialog } from "@/features/workspace/components/role-dialog";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

/** Groups of people by what they may read. */
export function Roles() {
  const { workspace } = useShell();
  const query = useQuery(peopleQuery(workspace.id));
  // Only the agents this person can see, so the list tells nobody of one that is not for them.
  const agentList = useQuery(agentsQuery(workspace.id));
  const agents = agentList.data ?? [];
  const [isAdding, setIsAdding] = useState(false);
  const isManager = can(workspace.role, "roles.manage");
  return (
    <Screen
      title="Roles"
      actions={
        isManager ? (
          <Button
            size="sm"
            onClick={() => {
              setIsAdding(true);
            }}
          >
            <Plus aria-hidden data-icon="inline-start" />
            New role
          </Button>
        ) : null
      }
    >
      <p className="text-sm text-muted-foreground">
        Open a page to a role, and everyone in the role can read it. A public agent reads with the
        roles it is given, and people in a role can be the ones who change it. What someone can
        change in the workspace depends on whether they are owner, admin or member.
        {isManager ? null : " Only the owner can change roles."}
      </p>
      <Loaded query={query}>
        {({ members, readRoles }) => (
          <>
            {agentList.isLoadingError ? (
              <NotLoaded query={agentList}>
                The agents did not load. So nobody can see here which of them use a role.
              </NotLoaded>
            ) : null}
            {readRoles.length > 0 ? (
              <ItemGroup>
                {readRoles.map((role) => (
                  <RoleItem
                    key={role.id}
                    role={role}
                    members={members}
                    reading={agents.flatMap(({ name, access }) =>
                      access.kind === "public" && access.reads.includes(role.id) ? [name] : [],
                    )}
                    editing={agents.flatMap(({ name, access }) =>
                      access.kind === "public" && access.edits.includes(role.id) ? [name] : [],
                    )}
                    isManager={isManager}
                  />
                ))}
              </ItemGroup>
            ) : (
              <EmptyState
                icon={Tag}
                title="No roles yet"
                body="A role such as Finance or Leadership saves you from choosing the same people for every page."
              />
            )}
            <RoleDialog
              isOpen={isAdding}
              onOpenChange={setIsAdding}
              members={members}
              onSaved={({ name }) => {
                setIsAdding(false);
                toast.success(`${name} is ready to use.`);
              }}
            />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function RoleItem({
  role,
  members,
  reading,
  editing,
  isManager,
}: {
  role: ReadRole;
  members: Array<Member>;
  /** The names of the agents that read with this role. */
  reading: Array<string>;
  /** The names of the agents that people in this role can edit. */
  editing: Array<string>;
  isManager: boolean;
}) {
  const people = members.filter(({ userId }) => role.memberIds.includes(userId));
  return (
    <Item variant="outline" role="listitem">
      <ItemMedia variant="icon">
        <Tag aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">
          {role.name}
          {role.unrestricted ? <Badge variant="secondary">Reads every page</Badge> : null}
        </ItemTitle>
        <ItemDescription>
          {people.length > 0 ? formatNames(people.map(({ name }) => name)) : "Nobody yet"}
        </ItemDescription>
        {reading.length > 0 ? (
          <ItemDescription>
            {formatNames(reading)} {reading.length === 1 ? "reads" : "read"} with it
          </ItemDescription>
        ) : null}
        {editing.length > 0 ? (
          <ItemDescription>Its people can edit {formatNames(editing)}</ItemDescription>
        ) : null}
      </ItemContent>
      {isManager ? (
        <ItemActions>
          <RoleMenu role={role} members={members} />
        </ItemActions>
      ) : null}
    </Item>
  );
}

function RoleMenu({ role, members }: { role: ReadRole; members: Array<Member> }) {
  const { workspace } = useShell();
  const [open, setOpen] = useState<"edit" | "delete" | null>(null);
  const remove = useDeleteRole(workspace.id, role.id);
  const close = () => {
    setOpen(null);
  };
  return (
    <>
      <RowMenu name={role.name}>
        <DropdownMenuItem
          onClick={() => {
            setOpen("edit");
          }}
        >
          <Pencil />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setOpen("delete");
          }}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </RowMenu>
      <RoleDialog
        isOpen={open === "edit"}
        onOpenChange={close}
        role={role}
        members={members}
        onSaved={({ name }) => {
          close();
          toast.success(`${name} was saved.`);
        }}
      />
      <Confirm
        isOpen={open === "delete"}
        onOpenChange={close}
        icon={Trash2}
        title={`Delete ${role.name}?`}
        body="Its people stay in the workspace. They lose the pages they could read only through this role. A role that an agent still has cannot be deleted."
        action="Delete role"
        mutation={remove}
        onDone={() => toast.success(`${role.name} was deleted.`)}
      />
    </>
  );
}

import { can, endpoints } from "@company/shared";
import type { Member, ReadRole } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { Loaded } from "@/components/feedback";
import { RoleDialog } from "@/components/role-dialog";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { call } from "@/lib/api";
import { formatNames } from "@/lib/messages";
import { peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

/** Groups of people by what they may read. */
export function Roles() {
  const { workspace } = useShell();
  const query = useQuery(peopleQuery(workspace.id));
  const [isAdding, setIsAdding] = useState(false);
  const isManager = can(workspace.role, "roles.manage");
  return (
    <Screen
      title="Roles"
      workspace={workspace.name}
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
        Open a page to a role, and everyone in the role can read it. What someone can change in the
        workspace depends on whether they are owner, admin or member.
        {isManager ? null : " Only the owner can change roles."}
      </p>
      <Loaded query={query}>
        {({ members, readRoles }) => (
          <>
            {readRoles.length > 0 ? (
              <ItemGroup>
                {readRoles.map((role) => (
                  <RoleItem key={role.id} role={role} members={members} isManager={isManager} />
                ))}
              </ItemGroup>
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Tag aria-hidden />
                  </EmptyMedia>
                  <EmptyTitle>No roles yet</EmptyTitle>
                  <EmptyDescription>
                    A role such as Finance or Leadership saves you from choosing the same people for
                    every page.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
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
  isManager,
}: {
  role: ReadRole;
  members: Array<Member>;
  isManager: boolean;
}) {
  const people = members.filter(({ userId }) => role.memberIds.includes(userId));
  return (
    <Item variant="outline" role="listitem">
      <ItemMedia variant="icon">
        <Tag aria-hidden />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">{role.name}</ItemTitle>
        <ItemDescription>
          {people.length > 0 ? formatNames(people.map(({ name }) => name)) : "Nobody yet"}
        </ItemDescription>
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
  const remove = useChange(workspace.id, () =>
    call(endpoints.deleteReadRole, { workspaceId: workspace.id, roleId: role.id }, null),
  );
  const close = () => {
    setOpen(null);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${role.name}`} />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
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
        </DropdownMenuContent>
      </DropdownMenu>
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
        body="Its people stay in the workspace. They lose the pages they could read only through this role."
        action="Delete role"
        mutation={remove}
        onDone={() => toast.success(`${role.name} was deleted.`)}
      />
    </>
  );
}

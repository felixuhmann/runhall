import { can } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import { Check, Plus, Settings, UserPlus } from "lucide-react";
import { Link } from "react-router";
import { railItemClass } from "@/app/shell/area-rail";
import { Hint } from "@/components/common/hint";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkspaceMark } from "@/features/people/parts/names";

export function WorkspaceMenu({ me, workspace }: { me: Me; workspace: Workspace }) {
  return (
    <DropdownMenu>
      <Hint label={workspace.name} side="right">
        <DropdownMenuTrigger
          aria-label={`${workspace.name}, menu`}
          render={<button type="button" className={railItemClass} />}
        >
          <WorkspaceMark name={workspace.name} />
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent side="right" align="start" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {me.workspaces.map(({ id, name }) => (
            <DropdownMenuItem key={id} render={<Link to={`/w/${id}/inbox`} />}>
              <WorkspaceMark name={name} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {id === workspace.id ? <Check aria-label="Current" /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem render={<Link to="/workspaces/new" />}>
            <Plus />
            Create workspace
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {can(workspace.role, "people.manage") ? (
            <DropdownMenuItem
              render={<Link to={`/w/${workspace.id}/settings/members?invite=true`} />}
            >
              <UserPlus />
              Invite people
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem render={<Link to={`/w/${workspace.id}/settings`} />}>
            <Settings />
            Settings
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

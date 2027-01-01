import type { Me } from "@company/shared";
import { ChevronRight, Plus } from "lucide-react";
import { Link, Navigate } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { AccountCard } from "@/features/account/parts/account-frame";
import { WorkspaceMark } from "@/features/people/parts/names";
import { roleName } from "@/features/workspace/model/wording";

export function Start({ me }: { me: Me }) {
  const [first, second] = me.workspaces;
  if (second) {
    return <Navigate to="/workspaces" replace />;
  }
  return <Navigate to={first ? `/w/${first.id}/inbox` : "/workspaces/new"} replace />;
}

export function Workspaces({ me }: { me: Me }) {
  return (
    <AccountCard
      title="Your workspaces"
      description="Choose where to work. Each workspace has its own people and settings."
    >
      <ul className="grid gap-2">
        {me.workspaces.map((workspace) => (
          <li key={workspace.id}>
            <Item variant="outline" size="sm" render={<Link to={`/w/${workspace.id}/inbox`} />}>
              <ItemMedia>
                <WorkspaceMark name={workspace.name} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="wrap-anywhere">{workspace.name}</ItemTitle>
                <ItemDescription>{roleName[workspace.role]}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
      <LinkButton icon={Plus} to="/workspaces/new" variant="outline">
        Create workspace
      </LinkButton>
    </AccountCard>
  );
}

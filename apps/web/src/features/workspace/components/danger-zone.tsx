import { can } from "@company/shared";
import { LogOut, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { useLeaving } from "@/features/issues/parts/leaving";
import { useDeleteWorkspace, useLeaveWorkspace } from "@/features/workspace/api/mutations";
import { useShell } from "@/hooks/use-shell";

/** Both ways out of a workspace. The owner can only delete it, and everyone else can only leave. */
export function DangerZone() {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"leave" | "delete" | null>(null);
  const isOwner = can(workspace.role, "workspace.delete");
  const leave = useLeaveWorkspace(workspace.id, me.user.id);
  const remove = useDeleteWorkspace(workspace.id);
  const { sentence, ...count } = useLeaving("You are", me.user.id, open === "leave");
  const close = () => {
    setOpen(null);
  };
  const done = () => void navigate("/", { replace: true });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Danger zone</CardTitle>
      </CardHeader>
      <CardContent>
        <ItemGroup>
          <Item variant="outline">
            <ItemContent>
              <ItemTitle>Leave workspace</ItemTitle>
              <ItemDescription>
                {isOwner
                  ? "You own this workspace. Transfer ownership to someone in Teammates first."
                  : "You lose access right away, and pending invitations you sent stop working."}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                variant="outline"
                size="sm"
                disabled={isOwner}
                onClick={() => {
                  setOpen("leave");
                }}
              >
                <LogOut aria-hidden data-icon="inline-start" />
                Leave workspace
              </Button>
            </ItemActions>
          </Item>
          {isOwner ? (
            <Item variant="outline">
              <ItemContent>
                <ItemTitle>Delete workspace</ItemTitle>
                <ItemDescription>
                  Deletes its pages, agents, threads and settings for everyone. Nobody can undo it.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setOpen("delete");
                  }}
                >
                  <Trash2 aria-hidden data-icon="inline-start" />
                  Delete workspace
                </Button>
              </ItemActions>
            </Item>
          ) : null}
        </ItemGroup>
      </CardContent>
      <Confirm
        isOpen={open === "leave"}
        onOpenChange={close}
        icon={LogOut}
        title={`Leave ${workspace.name}?`}
        body={`You lose access right away. Threads that only you could read are deleted, and shared threads stay. Agents you shared stay with whoever has them. You need a new invitation to return.${sentence}`}
        {...count}
        action="Leave workspace"
        mutation={leave}
        onDone={done}
      />
      <Confirm
        isOpen={open === "delete"}
        onOpenChange={close}
        icon={Trash2}
        title={`Delete ${workspace.name}?`}
        body="Its pages, agents, threads, roles and model connections are deleted for everyone. Nobody can undo this."
        typed={workspace.name}
        action="Delete workspace"
        mutation={remove}
        onDone={() => {
          toast.success(`${workspace.name} was deleted.`);
          done();
        }}
      />
    </Card>
  );
}

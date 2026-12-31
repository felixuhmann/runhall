import type { Agent } from "@company/shared";
import { Copy, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { ActionItem } from "@/components/common/action-item";
import { Confirm } from "@/components/common/confirm";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { useDeleteAgent, useSetLearns } from "@/features/agents/api/mutations";
import { CopyAgentDialog } from "@/features/agents/components/copy-agent-dialog";
import { agentsPath } from "@/features/agents/model/address";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** Applies at once and makes no version, because it changes nothing about how the agent works. */
export function Learns({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const change = useSetLearns(workspace.id, agent.id);
  return (
    <Item variant="outline">
      <ItemContent className="min-w-0">
        <ItemTitle>Learns from its work</ItemTitle>
        <p className="text-sm text-muted-foreground">
          After longer work it looks back by itself and may improve one of its skills. The thread
          shows what it learned, with Undo. It still saves what someone asks it to save when this is
          off.
        </p>
      </ItemContent>
      <ItemActions>
        <Switch
          aria-label="Learns from its work"
          checked={change.isPending ? change.variables : agent.learns}
          disabled={change.isPending}
          onCheckedChange={(next) => {
            change.mutate(next, { onError: (error) => toast.error(explain(error)) });
          }}
        />
      </ItemActions>
    </Item>
  );
}

export function CopyAsPublic({ agent }: { agent: Agent }) {
  const [isCopying, setIsCopying] = useState(false);
  return (
    <ActionItem
      title="Copy as public agent"
      text="Makes an agent for the team with these instructions. It reads with roles of its own instead of each person’s access. This one stays as it is."
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setIsCopying(true);
        }}
      >
        <Copy aria-hidden data-icon="inline-start" />
        Copy as public agent
      </Button>
      {isCopying ? (
        <CopyAgentDialog
          agent={agent}
          onClose={() => {
            setIsCopying(false);
          }}
        />
      ) : null}
    </ActionItem>
  );
}

export function DeleteAgent({ agent, onDeleted }: { agent: Agent; onDeleted: () => void }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isAsking, setIsAsking] = useState(false);
  const remove = useDeleteAgent(workspace.id, agent.id);
  const others = agent.shares.length;
  return (
    <ActionItem
      title="Delete agent"
      text="Deletes its threads, its versions and everything that only it has. Nobody can undo it."
    >
      <Button
        variant="destructive"
        size="sm"
        onClick={() => {
          setIsAsking(true);
        }}
      >
        <Trash2 aria-hidden data-icon="inline-start" />
        Delete agent
      </Button>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Trash2}
        title={`Delete ${agent.name}?`}
        body={`Its instructions, its versions and every thread with it are deleted${
          agent.access.kind === "public"
            ? ", also the threads of everyone else who uses it"
            : others > 0
              ? `, also those of the ${others === 1 ? "teammate" : `${others} teammates`} who can use it`
              : ""
        }. So are the skills, plugins and MCP servers that only it has, with their accounts. What it is doing now stops. Nobody can undo this.`}
        action="Delete agent"
        mutation={remove}
        onDone={() => {
          onDeleted();
          toast.success(`${agent.name} was deleted.`);
          void navigate(agentsPath(workspace.id), { replace: true });
        }}
      />
    </ActionItem>
  );
}

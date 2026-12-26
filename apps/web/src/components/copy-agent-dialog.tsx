import type { Agent } from "@company/shared";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { NewAgentDialog } from "@/components/new-agent-dialog";
import { agentPath, agentSettingsPath } from "@/lib/agents";
import { useShell } from "@/routes/shell";

/**
 * The kind of an agent never changes, so a private one becomes public as a copy. Everyone who can
 * use it can copy the version they have.
 */
export function CopyAgentDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  return (
    <NewAgentDialog
      isOpen
      from={agent}
      onOpenChange={onClose}
      onCreated={(copy) => {
        toast.success(`${copy.name} is now also a public agent.`);
        void navigate(
          copy.canEdit
            ? agentSettingsPath(workspace.id, copy.id)
            : agentPath(workspace.id, copy.id),
        );
      }}
    />
  );
}

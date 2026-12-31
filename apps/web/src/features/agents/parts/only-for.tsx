import type { AgentSummary } from "@company/shared";
import { Link } from "react-router";
import { agentSettingsPath } from "@/features/agents/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";

/** Names the only agent that something belongs to, with a link for whoever can edit it. */
export function OnlyFor({
  agent: { id, name, face },
  canEdit,
  tab = "",
}: {
  agent: Pick<AgentSummary, "id" | "name" | "face">;
  canEdit: boolean;
  /** The part of its settings that shows it. */
  tab?: "" | "/tools";
}) {
  const { workspace } = useShell();
  return (
    <span className="flex items-center gap-1.5">
      <AgentFace face={face} />
      {canEdit ? (
        <Link
          className="min-w-0 underline underline-offset-3"
          to={agentSettingsPath(workspace.id, id) + tab}
        >
          Only for {name}
        </Link>
      ) : (
        <span className="min-w-0">Only for {name}</span>
      )}
    </span>
  );
}

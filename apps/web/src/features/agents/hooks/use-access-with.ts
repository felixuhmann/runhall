import type { AgentRoles, ReadRole } from "@company/shared";
import { accessWith } from "@/features/agents/model/roles";
import { useShell } from "@/hooks/use-shell";

/** How this person stands to an agent with these roles. */
export function useAccessWith(roles: AgentRoles, readRoles: Array<ReadRole>) {
  const { me, workspace } = useShell();
  return accessWith(roles, readRoles, {
    userId: me.user.id,
    isOwner: workspace.role === "owner",
    isAdmin: workspace.role === "admin",
  });
}

import { agentPath, agentsPath } from "@/features/agents/model/address";

export const conversationPath = (workspaceId: string, agentId: string, conversationId: string) =>
  `${agentPath(workspaceId, agentId)}/threads/${conversationId}`;

/** The same thread between the threads of all agents. */
export const threadAmongAllPath = (workspaceId: string, conversationId: string) =>
  `${agentsPath(workspaceId)}/threads/${conversationId}`;

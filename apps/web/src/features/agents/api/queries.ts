import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** What an agent may do, for whoever can edit it. */
export const agentToolsQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-tools", agentId],
    queryFn: ({ signal }) => call(endpoints.agentTools, { workspaceId, agentId }, null, signal),
  });

/** Every agent this person can use or edit. */
export const agentsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agents"],
    queryFn: ({ signal }) => call(endpoints.agents, { workspaceId }, null, signal),
  });

export const agentQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent", agentId],
    queryFn: ({ signal }) => call(endpoints.agent, { workspaceId, agentId }, null, signal),
  });

/** What the agent changed lately, while its page is open. */
export const agentChangesQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-changes", agentId],
    queryFn: ({ signal }) => call(endpoints.agentChanges, { workspaceId, agentId }, null, signal),
    refetchInterval: 5000,
  });

/** What the agent knows about this person. Opening it never shows a note that was cleared since. */
export const noteQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "note", agentId],
    queryFn: ({ signal }) => call(endpoints.note, { workspaceId, agentId }, null, signal),
    gcTime: 0,
  });

export const agentVersionsQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-versions", agentId],
    queryFn: ({ signal }) => call(endpoints.agentVersions, { workspaceId, agentId }, null, signal),
  });

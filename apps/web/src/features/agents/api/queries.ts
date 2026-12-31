import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** What an agent may do, for whoever can edit it. */
export const agentToolsQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-tools", agentId],
    queryFn: ({ signal }) =>
      call(api.agentTools.list, { param: { workspaceId, agentId } }, { signal }),
  });

/** Every agent this person can use or edit. */
export const agentsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agents"],
    queryFn: ({ signal }) => call(api.agents.list, { param: { workspaceId } }, { signal }),
  });

export const agentQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent", agentId],
    queryFn: ({ signal }) => call(api.agents.read, { param: { workspaceId, agentId } }, { signal }),
  });

/** What the agent changed lately, while its page is open. */
export const agentChangesQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-changes", agentId],
    queryFn: ({ signal }) =>
      call(api.agents.listChanges, { param: { workspaceId, agentId } }, { signal }),
    refetchInterval: 5000,
  });

/** What the agent knows about this person. Opening it never shows a note that was cleared since. */
export const noteQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "note", agentId],
    queryFn: ({ signal }) =>
      call(api.agents.readNote, { param: { workspaceId, agentId } }, { signal }),
    gcTime: 0,
  });

export const agentVersionsQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "agent-versions", agentId],
    queryFn: ({ signal }) =>
      call(api.agents.listVersions, { param: { workspaceId, agentId } }, { signal }),
  });

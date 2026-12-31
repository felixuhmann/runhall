import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const skillServersQuery = (workspaceId: string, agentId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-servers", agentId],
    queryFn: ({ signal }) =>
      call(api.agentTools.listSkillServers, { param: { workspaceId, agentId } }, { signal }),
  });

export const serversQuery = (workspaceId: string, agentId?: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "servers", agentId],
    queryFn: ({ signal }) =>
      agentId
        ? call(api.toolServers.listOfAgent, { param: { workspaceId, agentId } }, { signal })
        : call(api.toolServers.list, { param: { workspaceId } }, { signal }),
  });

export const pluginsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "plugins"],
    queryFn: ({ signal }) => call(api.plugins.list, { param: { workspaceId } }, { signal }),
  });

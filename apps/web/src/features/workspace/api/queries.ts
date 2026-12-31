import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const workspaceQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "workspace"],
    queryFn: ({ signal }) => call(endpoints.workspace, { workspaceId }, null, signal),
  });

export const peopleQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "people"],
    queryFn: ({ signal }) => call(endpoints.people, { workspaceId }, null, signal),
  });

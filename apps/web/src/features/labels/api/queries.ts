import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Those of issues, companies and deals. */
export const labelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "labels"],
    queryFn: ({ signal }) => call(endpoints.labels, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

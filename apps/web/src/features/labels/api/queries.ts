import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Those of issues, companies and deals. */
export const labelsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "labels"],
    queryFn: ({ signal }) => call(api.labels.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

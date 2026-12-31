import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const searchQuery = (workspaceId: string, query: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "search", query],
    queryFn: ({ signal }) =>
      call(api.search.find, { param: { workspaceId }, json: { query } }, { signal }),
  });

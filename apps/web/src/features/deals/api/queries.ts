import { endpoints } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";
import { codeOf } from "@/lib/api/refusal";

export const dealsKey = (workspaceId: string) => [...workspaceKey(workspaceId), "deals"];
/** All deals and the stages they can be in. */
export const dealsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: dealsKey(workspaceId),
    queryFn: ({ signal }) => call(endpoints.deals, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const dealQuery = (workspaceId: string, dealId: string) =>
  queryOptions({
    queryKey: [...dealsKey(workspaceId), dealId],
    queryFn: ({ signal }) => call(endpoints.deal, { workspaceId, dealId }, null, signal),
    refetchInterval: 5000,
  });

/** The deal as it is now, when somebody else changed it meanwhile and it can still be read. */
export const newerDeal = async (error: unknown, workspaceId: string, dealId: string) =>
  codeOf(error) === "changed_elsewhere"
    ? await call(endpoints.deal, { workspaceId, dealId }, null).catch(() => null)
    : null;

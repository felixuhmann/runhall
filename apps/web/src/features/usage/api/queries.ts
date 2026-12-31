import { api } from "@company/shared";
import type { PlanPeriod, SpendingInput } from "@company/shared";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const personBudgetQuery = (workspaceId: string, userId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "budget", userId],
    queryFn: ({ signal }) =>
      call(api.spending.readPersonBudget, { param: { workspaceId, userId } }, { signal }),
    // A form begins with it, so every dialog asks again.
    gcTime: 0,
  });

export const spendingQuery = (workspaceId: string, input: SpendingInput) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "spending", input],
    queryFn: ({ signal }) =>
      call(api.spending.read, { param: { workspaceId }, json: input }, { signal }),
    placeholderData: keepPreviousData,
  });

export const ownUsageQuery = (workspaceId: string, month: string | null) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "usage", month],
    queryFn: ({ signal }) =>
      call(api.spending.readOwn, { param: { workspaceId }, json: { month } }, { signal }),
    placeholderData: keepPreviousData,
  });

/** What the caller used of their own plans. Threads and computers change it while it is open. */
export const planUsageQuery = (workspaceId: string, period: PlanPeriod) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "plan-usage", period],
    queryFn: ({ signal }) =>
      call(api.devices.readPlanUsage, { param: { workspaceId }, json: { period } }, { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.data?.plans.some(({ device }) => device.isReading) ? 1000 : 30_000,
  });

import { api } from "@company/shared";
import type { Budget } from "@company/shared";
import { call } from "@/lib/api/call";

/** Null takes the budget away. */
export const setBudget = (workspaceId: string, connectionId: string, budget: Budget | null) =>
  call(api.models.setBudget, { param: { workspaceId, connectionId }, json: { budget } });

/** Null takes the budget away. */
export const setPersonBudget = (workspaceId: string, userId: string, budget: Budget | null) =>
  call(api.spending.setPersonBudget, { param: { workspaceId, userId }, json: { budget } });

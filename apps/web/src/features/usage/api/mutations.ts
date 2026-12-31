import { endpoints } from "@company/shared";
import type { Budget } from "@company/shared";
import { call } from "@/lib/api/call";

/** Null takes the budget away. */
export const setBudget = (workspaceId: string, connectionId: string, budget: Budget | null) =>
  call(endpoints.setBudget, { workspaceId, connectionId }, { budget });

/** Null takes the budget away. */
export const setPersonBudget = (workspaceId: string, userId: string, budget: Budget | null) =>
  call(endpoints.setPersonBudget, { workspaceId, userId }, { budget });

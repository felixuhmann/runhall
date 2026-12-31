import type { ViewKind, Workspace } from "@company/shared";
import { dealsPath } from "@/features/deals/model/address";
import { issuesPath } from "@/features/issues/model/address";

export const viewKinds: Record<
  ViewKind,
  { path: (workspaceId: Workspace["id"], saved?: string) => string; mine: string; stay: string }
> = {
  issue: {
    path: (workspaceId, saved) => issuesPath(workspaceId, saved ? { saved } : {}),
    mine: "My issues",
    stay: "The issues in it stay as they are.",
  },
  deal: {
    path: (workspaceId, saved) => dealsPath(workspaceId, saved ? { saved } : {}),
    mine: "My deals",
    stay: "The deals in it stay as they are.",
  },
};

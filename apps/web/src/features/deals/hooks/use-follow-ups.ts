import { followUpsIn, isOpen } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { issuesQuery } from "@/features/issues/api/queries";
import { useShell } from "@/hooks/use-shell";

/** The follow-ups of all deals, out of the issues. */
export function useFollowUps() {
  const { workspace } = useShell();
  const query = useQuery(issuesQuery(workspace.id));
  const { data } = query;
  return {
    query,
    /** The open ones of each deal, the one that is due first in front. */
    followUps: useMemo(() => followUpsIn(data?.issues ?? []), [data]),
    finishedOf: (dealId: string) =>
      (data?.issues ?? []).filter((issue) => issue.dealId === dealId && !isOpen(issue.status)),
  };
}

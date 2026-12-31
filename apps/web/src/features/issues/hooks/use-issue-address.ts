import { useQueryStates } from "nuqs";
import { useMemo } from "react";
import { useMatch, useParams } from "react-router";
import { noViews, address, isWithinScope, issueViews } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { useViews } from "@/features/views/parts/use-views";

/**
 * The list that the address names, with the saved views there are. Within a project, a company or
 * Sales the path says which one.
 */
export function useIssueAddress(views = noViews) {
  const { projectId, companyId } = useParams();
  const isInSales = useMatch("/w/:workspaceId/sales/follow-ups") !== null;
  const [query, setQuery] = useQueryStates(address);
  const written = useMemo((): IssueAddress => {
    const from = {
      fromProject: projectId ?? query.fromProject,
      fromCompany: companyId ?? query.fromCompany,
      fromSales: isInSales || query.fromSales,
    };
    const isMine = from.fromSales && query.view === "mine";
    return isWithinScope(from) ? { ...query, ...from, view: isMine ? "mine" : "all" } : query;
  }, [projectId, companyId, isInSales, query]);
  return useViews(issueViews, written, setQuery, views);
}

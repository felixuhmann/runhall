import { useMutation, useQueryClient } from "@tanstack/react-query";
import { companiesKey } from "@/features/customers/api/queries";
import { dealsKey } from "@/features/deals/api/queries";
import { reloadIssues } from "@/features/issues/api/mutations";
import { labelsQuery } from "./queries.ts";

/** Changes a label or a saved view. Every list, issue, company and deal that is open shows it afterwards. */
export function useListChange<Output, Input>(
  workspaceId: string,
  mutationFn: (input: Input) => Promise<Output>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () =>
      Promise.all([
        reloadIssues(client, workspaceId),
        client.invalidateQueries({ queryKey: companiesKey(workspaceId) }),
        client.invalidateQueries({ queryKey: dealsKey(workspaceId) }),
        client.invalidateQueries(labelsQuery(workspaceId)),
      ]),
  });
}

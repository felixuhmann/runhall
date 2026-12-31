import { api } from "@company/shared";
import type { CreateLabelInput } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { companiesKey } from "@/features/customers/api/queries";
import { dealsKey } from "@/features/deals/api/queries";
import { reloadIssues } from "@/features/issues/api/mutations";
import { call } from "@/lib/api/call";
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

export const useCreateLabel = (workspaceId: string) =>
  useListChange(workspaceId, (input: CreateLabelInput) =>
    call(api.labels.create, { param: { workspaceId }, json: input }),
  );

export const useRenameLabel = (workspaceId: string, labelId: string) =>
  useListChange(workspaceId, (input: { name: string }) =>
    call(api.labels.rename, { param: { workspaceId, labelId }, json: input }),
  );

export const useDeleteLabel = (workspaceId: string, labelId: string) =>
  useListChange<null, void>(workspaceId, () =>
    call(api.labels.delete, { param: { workspaceId, labelId } }),
  );

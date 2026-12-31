import { api } from "@company/shared";
import type { IssueList } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { mergeIssues, sinceOf } from "@/features/issues/model/issues";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const issueKeyOf = (workspaceId: string) => [...workspaceKey(workspaceId), "issue"];

/** Every issue in its short form. After the first time it loads only what changed. */
export const issuesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "issues"],
    queryFn: async ({ client, queryKey, signal }) => {
      const state = client.getQueryState<IssueList>(queryKey);
      const known = state?.data;
      const since = sinceOf(known, state?.dataUpdatedAt ?? 0);
      return mergeIssues(
        known,
        await call(api.issues.list, { param: { workspaceId }, json: { since } }, { signal }),
      );
    },
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const issueQuery = (workspaceId: string, number: string) =>
  queryOptions({
    queryKey: [...issueKeyOf(workspaceId), number],
    queryFn: ({ signal }) => call(api.issues.read, { param: { workspaceId, number } }, { signal }),
    refetchInterval: 5000,
  });

export const trashedIssuesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "issues-trash"],
    queryFn: ({ signal }) => call(api.issues.listTrash, { param: { workspaceId } }, { signal }),
  });

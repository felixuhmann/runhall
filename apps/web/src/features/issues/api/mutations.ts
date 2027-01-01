import { api } from "@company/shared";
import type {
  ChangeIssueInput,
  Issue,
  IssueSummary,
  Workspace,
  SavePageInput,
  CreateIssueInput,
} from "@company/shared";
import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { describeIssueRefusal } from "@/features/issues/model/wording";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";
import { codeOf, isUnanswered } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { issuesQuery, issueQuery, issueKeyOf } from "./queries.ts";

/** The queue of all changes of properties, which `useIssueEdits` sends. */
const editsKeyOf = (workspaceId: string) => [...workspaceKey(workspaceId), "issue-edits"];
const editsScopeOf = (workspaceId: string) => ({ id: editsKeyOf(workspaceId).join(" ") });

/**
 * Waits for the changes of properties before. Done as soon as the issue is in Trash, so nobody waits on
 * its screen until everything has loaded again.
 */
export function useTrashIssue(workspaceId: string, number: number) {
  const client = useQueryClient();
  const list = issuesQuery(workspaceId);
  return useMutation({
    scope: editsScopeOf(workspaceId),
    mutationFn: () => call(api.issues.trash, { param: { workspaceId, number: String(number) } }),
    onSuccess: async () => {
      await client.cancelQueries(list);
      client.setQueryData(
        list.queryKey,
        (known) =>
          known && { ...known, issues: known.issues.filter((issue) => issue.number !== number) },
      );
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: workspaceKey(workspaceId) });
    },
  });
}

/** What saves in one issue goes one after another. */
export const issueScope = (workspaceId: string, number: number) => `issue ${workspaceId} ${number}`;

/** Saves something in an issue, and shows the answer or, when it was refused, how the issue is now. */
export async function saveInIssue(
  client: QueryClient,
  workspaceId: string,
  number: number,
  save: () => Promise<Issue>,
) {
  const current = issueQuery(workspaceId, String(number));
  try {
    const saved = await sendAndShow(client, current, save);
    void client.invalidateQueries(issuesQuery(workspaceId));
    return saved;
  } catch (error) {
    if (codeOf(error)) {
      await client.invalidateQueries(current);
    }
    throw error;
  }
}

/** For the text of the issue on the screen and for following it. Its properties go through `useIssueEdits`. */
function useIssueSave<Input>(
  workspaceId: string,
  number: number,
  save: (input: Input) => Promise<Issue>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => saveInIssue(client, workspaceId, number, () => save(input)),
    scope: { id: issueScope(workspaceId, number) },
  });
}

export const reloadIssues = (client: QueryClient, workspaceId: string) =>
  Promise.all([
    client.invalidateQueries(issuesQuery(workspaceId)),
    client.invalidateQueries({ queryKey: issueKeyOf(workspaceId) }),
  ]);

/** What someone asks of one issue. `issue` is what they saw. */
export interface IssueEdit {
  issue: IssueSummary;
  input: ChangeIssueInput | "trash";
}
export interface RefusedEdit {
  issue: IssueSummary;
  reason: string;
}

const isEdits = (sent: unknown): sent is Array<IssueEdit> => Array.isArray(sent);

const EDITS_AT_ONCE = 6;

/**
 * Changes one issue or many, each alone. Gives back those that were refused and why, once every list
 * and screen shows how all of them stand. Whatever comes after waits for it. One that got no answer
 * is sent once more, because a change that was saved already counts as saved.
 */
export function useIssueEdits({ id: workspaceId, issuePrefix }: Workspace) {
  const client = useQueryClient();
  const mutationKey = editsKeyOf(workspaceId);
  const send = async ({ issue: { number }, input }: IssueEdit): Promise<string | null> => {
    const target = { workspaceId, number: String(number) };
    const attempt = () =>
      input === "trash"
        ? call(api.issues.trash, { param: target })
        : call(api.issues.change, { param: target, json: input });
    try {
      await attempt().catch((error: unknown) => {
        if (isUnanswered(error)) {
          return attempt();
        }
        throw error;
      });
      return null;
    } catch (error) {
      const activity =
        codeOf(error) === "changed_elsewhere"
          ? await call(api.issues.read, { param: target }).then(
              (issue) => issue.activity,
              () => [],
            )
          : [];
      return describeIssueRefusal(
        error instanceof Error ? error : new Error("Unknown"),
        input,
        activity,
        issuePrefix,
      );
    }
  };
  const edits = useMutation({
    mutationKey,
    scope: editsScopeOf(workspaceId),
    mutationFn: async (asked: Array<IssueEdit>): Promise<Array<RefusedEdit>> => {
      const waiting = asked.values();
      const refused: Array<RefusedEdit> = [];
      const work = async () => {
        for (const edit of waiting) {
          const reason = await send(edit);
          if (reason !== null) {
            refused.push({ issue: edit.issue, reason });
          }
        }
      };
      await Promise.all(Array.from({ length: EDITS_AT_ONCE }, work));
      return refused;
    },
    onSettled: () => reloadIssues(client, workspaceId),
  });
  const running = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: ({ state }) =>
      isEdits(state.variables) ? state.variables.map(({ issue }) => issue.id) : [],
  });
  return { edits, running: new Set(running.flat()) };
}

/** Only the text of an issue. The function gives the issue as it is saved. */
export function useSaveIssueText(workspaceId: string, number: number) {
  const target = { workspaceId, number: String(number) };
  const save = (input: SavePageInput, isLast = false) =>
    call(api.issues.saveText, { param: target, json: input }, { keepalive: isLast });
  const { mutateAsync } = useIssueSave(workspaceId, number, save);
  return (input: SavePageInput, isLast: boolean) =>
    // A window that closes cannot wait for the changes before this one.
    isLast ? save(input, true) : mutateAsync(input);
}

export const useCreateIssue = (workspaceId: string) =>
  useChange(workspaceId, (input: CreateIssueInput) =>
    call(api.issues.create, { param: { workspaceId }, json: input }),
  );

export const useRestoreIssue = (workspaceId: string, number: number) =>
  useChange(workspaceId, () =>
    call(api.issues.restore, { param: { workspaceId, number: String(number) } }),
  );

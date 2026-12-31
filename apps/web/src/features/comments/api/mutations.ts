import { api } from "@company/shared";
import type { ActivityTarget, ChangeActivityInput, Issue, LogActivityInput } from "@company/shared";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { issueScope, saveInIssue } from "@/features/issues/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { reloadWorkspace } from "@/lib/api/use-change";

/** Where someone comments, and how it is saved there. */
export interface CommentPlace {
  what: "issue" | ActivityTarget["kind"];
  /** What saves in one place goes one after another. */
  scope: string;
  add: (comment: { id: string; parentId: string | null; body: string }) => Promise<void>;
  edit: (id: string, body: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  follow: (following: boolean) => Promise<void>;
}

export function useIssueComments(number: number): CommentPlace {
  const { workspace } = useShell();
  const client = useQueryClient();
  const target = { workspaceId: workspace.id, number: String(number) };
  const save = async (send: () => Promise<Issue>) => {
    await saveInIssue(client, workspace.id, number, send);
  };
  return {
    what: "issue",
    scope: issueScope(workspace.id, number),
    add: (comment) => save(() => call(api.issues.comment, { param: target, json: comment })),
    edit: (commentId, body) =>
      save(() => call(api.issues.editComment, { param: { ...target, commentId }, json: { body } })),
    remove: (commentId) =>
      save(() => call(api.issues.deleteComment, { param: { ...target, commentId } })),
    follow: (following) =>
      save(() => call(api.issues.follow, { param: target, json: { following } })),
  };
}

type Logged = Exclude<LogActivityInput, { kind: "comment" }>;
export interface SalesPlace extends CommentPlace {
  about: ActivityTarget;
  log: (activity: Omit<Logged, "about" | "messageId">) => Promise<void>;
  change: (id: string, to: Extract<ChangeActivityInput, { kind: "logged" }>) => Promise<void>;
}

/** The same below a company or a deal, where people also log calls, meetings and emails. */
export function useSalesComments(about: ActivityTarget): SalesPlace {
  const { workspace } = useShell();
  const client = useQueryClient();
  const target = { workspaceId: workspace.id };
  // The other one of the two, its contacts and every list show some of it too.
  const save = async <Answer>(send: () => Promise<Answer>) => {
    try {
      await send();
    } finally {
      await reloadWorkspace(client, workspace.id);
    }
  };
  const change = (activityId: string, to: ChangeActivityInput) =>
    save(() => call(api.salesActivity.change, { param: { ...target, activityId }, json: to }));
  return {
    what: about.kind,
    about,
    scope: `${about.kind} ${workspace.id} ${about.id}`,
    add: (comment) =>
      save(() =>
        call(api.salesActivity.log, {
          param: target,
          json: { kind: "comment", about, ...comment },
        }),
      ),
    log: ({ kind, ...logged }) =>
      save(() =>
        call(api.salesActivity.log, {
          param: target,
          json:
            kind === "email"
              ? { kind, about, ...logged, messageId: null }
              : { kind, about, ...logged },
        }),
      ),
    edit: (id, body) => change(id, { kind: "comment", body }),
    change,
    remove: (activityId) =>
      save(() => call(api.salesActivity.delete, { param: { ...target, activityId } })),
    follow: (following) =>
      save(() => call(api.salesActivity.follow, { param: target, json: { about, following } })),
  };
}

/** For what is written, deleted or followed in one place, one after another. */
export const useInPlace = <Input = void>(
  scope: string,
  mutationFn: (input: Input) => Promise<void>,
) => useMutation({ mutationFn, scope: { id: scope } });

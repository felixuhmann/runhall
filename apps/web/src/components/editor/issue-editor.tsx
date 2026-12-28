import { endpoints } from "@company/shared";
import type { Issue, SavePageInput } from "@company/shared";
import { useEffect } from "react";
import { RestoreIssue } from "@/components/issues/restore-issue";
import { LeaveGuard } from "@/components/leave-guard";
import { call } from "@/lib/api";
import type { Autosave } from "@/lib/autosave";
import { issuePath } from "@/lib/issues";
import { useIssueChange } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";
import { DraftNotice, useDraft } from "./draft.tsx";
import { IssueText } from "./issue-text.tsx";

export default function IssueEditor({
  issue,
  gone,
  onDraft,
  onState,
}: {
  /** The newest version this window knows. */
  issue: Issue;
  /** Why it can no longer be read, while there is still a draft of it. */
  gone: Error | null;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
  onState: (draft: Pick<Autosave<Issue>, "state" | "flush">) => void;
}) {
  const { workspace } = useShell();
  const draft = useDraft({ newest: issue, caret: null, send: useSave(issue.number), onDraft });
  const { handle, autosave, state, start } = draft;
  useEffect(() => {
    onState({ state, flush: autosave.flush });
  }, [onState, state, autosave]);
  return (
    <>
      <LeaveGuard draft={autosave} />
      <IssueText
        key={start.text.revision}
        ref={handle}
        start={start.text}
        caret={start.caret}
        notice={
          <DraftNotice
            draft={draft}
            newest={issue}
            what="issue"
            path={issuePath(workspace.id, issue.number)}
            gone={gone}
            whenGone={
              <RestoreIssue
                isSmall
                number={issue.number}
                onRestored={() => void autosave.flush()}
              />
            }
          />
        }
        onEdit={autosave.touch}
        onSave={() => void autosave.flush()}
      />
    </>
  );
}

function useSave(number: number) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, number: String(number) };
  const save = (input: SavePageInput, isLast = false) =>
    call(endpoints.saveIssueText, target, input, undefined, isLast);
  const { mutateAsync } = useIssueChange(workspace.id, number, (input: SavePageInput) =>
    save(input),
  );
  return (input: SavePageInput, isLast: boolean) =>
    // A window that closes cannot wait for the changes before this one.
    isLast ? save(input, true) : mutateAsync(input);
}

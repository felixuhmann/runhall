import type { Issue } from "@company/shared";
import { useEffect } from "react";
import { DraftNotice } from "@/features/editor/parts/draft-notice";
import { useDraft } from "@/features/editor/parts/use-draft";
import { useSaveIssueText } from "@/features/issues/api/mutations";
import { RestoreIssue } from "@/features/issues/components/restore-issue";
import { issuePath } from "@/features/issues/model/address";
import { useShell } from "@/hooks/use-shell";
import type { Autosave, SaveState } from "@/lib/autosave";
import { IssueText } from "./issue-text.tsx";

export interface IssueDraft {
  state: SaveState;
  autosave: Autosave<Issue>;
}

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
  onState: (draft: IssueDraft) => void;
}) {
  const { workspace } = useShell();
  const { handle, autosave, state, start, discard } = useDraft({
    newest: issue,
    caret: null,
    send: useSaveIssueText(workspace.id, issue.number),
    onDraft,
  });
  useEffect(() => {
    onState({ state, autosave });
  }, [onState, state, autosave]);
  return (
    <IssueText
      key={start.text.revision}
      ref={handle}
      start={start.text}
      caret={start.caret}
      notice={
        <DraftNotice
          autosave={autosave}
          state={state}
          discard={discard}
          newest={issue}
          what="issue"
          path={issuePath(workspace.id, issue.number)}
          gone={gone}
          whenGone={
            <RestoreIssue isSmall number={issue.number} onRestored={() => void autosave.flush()} />
          }
        />
      }
      onEdit={autosave.touch}
      onSave={() => void autosave.flush()}
    />
  );
}

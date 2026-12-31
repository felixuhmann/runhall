import type { Page } from "@company/shared";
import type { ReactNode } from "react";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DraftNotice } from "@/features/editor/parts/draft-notice";
import { SaveStatus } from "@/features/editor/parts/save-status";
import { useDraft } from "@/features/editor/parts/use-draft";
import { useSavePage } from "@/features/pages/api/mutations";
import { NEW_PAGE_TITLE, pagePath } from "@/features/pages/model/address";
import { useShell } from "@/hooks/use-shell";
import { DocumentEditor } from "./document-editor.tsx";
import { EditorItems } from "./editor-menu.tsx";

/** Nobody has written in it yet, so whoever opens it names it first. */
const isNew = ({ title, body, revision }: Page) =>
  title === NEW_PAGE_TITLE && body === "" && revision === 1;

/** A page that saves itself while someone writes it. */
export default function PageEditor({
  page,
  onDraft,
  trail,
  description,
  actions,
}: {
  /** The newest version this window knows. */
  page: Page;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
  trail: Array<{ label: string; to: string }>;
  description: ReactNode;
  /** What can be done with the page. Its menu begins with the items of the editor. */
  actions: (items: ReactNode) => ReactNode;
}) {
  const { workspace } = useShell();
  const { handle, autosave, state, start, discard } = useDraft({
    newest: page,
    caret: isNew(page) ? "title" : null,
    send: useSavePage(workspace.id, page.id),
    onDraft,
  });
  return (
    <>
      <LeaveGuard draft={autosave} />
      <DocumentEditor
        key={start.text.revision}
        ref={handle}
        name={page.title}
        start={start.text}
        caret={start.caret}
        trail={trail}
        description={description}
        pageId={page.id}
        actions={(controls) => (
          <>
            <SaveStatus state={state} />
            {actions(<EditorItems controls={controls} />)}
          </>
        )}
        notice={
          <DraftNotice
            autosave={autosave}
            state={state}
            discard={discard}
            newest={page}
            what="page"
            path={pagePath(workspace.id, page.id)}
          />
        }
        onEdit={autosave.touch}
        onSave={() => void autosave.flush()}
      />
    </>
  );
}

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
  description,
  actions,
  bar,
  tools,
}: {
  /** The newest version this window knows. */
  page: Page;
  description: ReactNode;
  /** What can be done with the page. Its menu begins with the items of the editor. `save` saves at once. */
  actions: (items: ReactNode, save: () => Promise<boolean>) => ReactNode;
  /** Where the screen has room for the actions. */
  bar: HTMLElement | null;
  /** Where it has room for the tools of the text. */
  tools: HTMLElement | null;
}) {
  const { workspace } = useShell();
  const { handle, autosave, state, start, discard } = useDraft({
    newest: page,
    caret: isNew(page) ? "title" : null,
    send: useSavePage(workspace.id, page.id),
  });
  return (
    <>
      <LeaveGuard draft={autosave} />
      <DocumentEditor
        key={start.text.revision}
        ref={handle}
        start={start.text}
        caret={start.caret}
        description={description}
        pageId={page.id}
        bar={bar}
        tools={tools}
        actions={(controls) => (
          <>
            <SaveStatus state={state} />
            {actions(<EditorItems controls={controls} />, autosave.flush)}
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

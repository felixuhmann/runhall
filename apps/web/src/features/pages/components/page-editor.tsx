import { endpoints } from "@company/shared";
import type { Page, SavePageInput } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DraftNotice, useDraft } from "@/features/editor/parts/draft";
import { SaveStatus } from "@/features/editor/parts/save-status";
import { pageQuery, pagesQuery, revisionsQuery } from "@/features/pages/api/queries";
import { NEW_PAGE_TITLE, pagePath } from "@/features/pages/model/pages";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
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
  const draft = useDraft({
    newest: page,
    caret: isNew(page) ? "title" : null,
    send: useSave(page.id),
    onDraft,
  });
  const { handle, autosave, state, start } = draft;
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
            draft={draft}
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

/** Saves without loading the whole workspace again, because it happens every few seconds. */
function useSave(pageId: string) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const current = pageQuery(workspace.id, pageId);
  const { mutateAsync } = useMutation({
    mutationFn: ({ input, isLast }: { input: SavePageInput; isLast: boolean }) =>
      sendAndShow(client, current, () =>
        call(endpoints.savePage, { workspaceId: workspace.id, pageId }, input, undefined, isLast),
      ),
    onSuccess: (saved) => {
      const { title } = client.getQueryData(current.queryKey) ?? saved;
      client.setQueryData(pagesQuery(workspace.id).queryKey, (pages) =>
        pages?.map((listed) => (listed.id === pageId ? { ...listed, title } : listed)),
      );
      void client.invalidateQueries(revisionsQuery(workspace.id, pageId));
    },
    onError: (error) => {
      if (codeOf(error) === "changed_elsewhere") {
        void client.invalidateQueries(current);
      }
    },
  });
  return (input: SavePageInput, isLast: boolean) => mutateAsync({ input, isLast });
}

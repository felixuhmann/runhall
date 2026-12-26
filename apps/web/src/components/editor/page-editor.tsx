import { endpoints } from "@company/shared";
import type { Page, SavePageInput } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Save, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { ErrorText } from "@/components/feedback";
import { LeaveGuard } from "@/components/leave-guard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { call, codeOf } from "@/lib/api";
import { Autosave } from "@/lib/autosave";
import { explainPage, formatInstant } from "@/lib/messages";
import { NEW_PAGE_TITLE, pagePath } from "@/lib/pages";
import { pageQuery, pagesQuery, revisionsQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";
import { DocumentEditor } from "./document-editor.tsx";
import type { Caret, DocumentHandle } from "./document-editor.tsx";
import { EditorItems } from "./menu.tsx";
import { SaveStatus } from "./save-status.tsx";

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
  children,
}: {
  /** The newest version this window knows. */
  page: Page;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
  trail: Array<{ label: string; to: string }>;
  description: string;
  /** What can be done with the page. Its menu begins with the items of the editor. */
  actions: (items: ReactNode) => ReactNode;
  children: ReactNode;
}) {
  const handle = useRef<DocumentHandle>(null);
  const send = useSave(page.id);
  // It reads when it saves, never while rendering.
  // oxlint-disable-next-line react/refs
  const [autosave] = useState(() => new Autosave(page, () => handle.current?.read() ?? page, send));
  const state = useSyncExternalStore(autosave.subscribe, autosave.getState);
  const [start, setStart] = useState<{ page: Page; caret: Caret | null }>({
    page,
    caret: isNew(page) ? "title" : null,
  });

  useEffect(() => {
    if (autosave.adopt(page)) {
      setStart({ page, caret: handle.current?.caret() ?? null });
    }
  }, [autosave, page]);

  const isSaved = state.kind === "saved";
  useEffect(() => {
    onDraft(!isSaved);
  }, [onDraft, isSaved]);

  useEffect(() => {
    const save = () => {
      if (document.visibilityState === "hidden") {
        void autosave.flush();
      }
    };
    document.addEventListener("visibilitychange", save);
    return () => {
      document.removeEventListener("visibilitychange", save);
      autosave.dispose();
    };
  }, [autosave]);

  return (
    <>
      <LeaveGuard draft={autosave} />
      <DocumentEditor
        // Another version is another text to edit, with its own history to undo.
        key={start.page.revision}
        ref={handle}
        name={page.title}
        start={start.page}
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
          <>
            {state.kind === "conflict" ? (
              <Conflict
                newer={page.revision > autosave.revision ? page : null}
                pageId={page.id}
                onOverwrite={autosave.overwrite}
                onDiscard={(newer) => {
                  if (autosave.adopt(newer, true)) {
                    setStart({ page: newer, caret: null });
                  }
                }}
              />
            ) : null}
            {state.kind === "refused" ? <ErrorText>{state.reason}</ErrorText> : null}
            {state.kind === "failed" ? <ErrorText>{explainPage(state.error)}</ErrorText> : null}
          </>
        }
        onEdit={autosave.touch}
        onSave={() => void autosave.flush()}
      >
        {children}
      </DocumentEditor>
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
      call(endpoints.savePage, { workspaceId: workspace.id, pageId }, input, undefined, isLast),
    onSuccess: async (saved) => {
      // An answer still on its way could be older than this one.
      await client.cancelQueries(current);
      client.setQueryData(current.queryKey, saved);
      client.setQueryData(pagesQuery(workspace.id).queryKey, (pages) =>
        pages?.map((listed) => (listed.id === pageId ? { ...listed, title: saved.title } : listed)),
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

/** Saving over a newer version names that version, so one saved after it is never lost unseen. */
function Conflict({
  newer,
  pageId,
  onOverwrite,
  onDiscard,
}: {
  /** Null until it has loaded. */
  newer: Page | null;
  pageId: string;
  onOverwrite: (baseRevision: number) => void;
  onDiscard: (newer: Page) => void;
}) {
  const { workspace } = useShell();
  return (
    <Alert variant="destructive">
      <AlertTitle>Someone saved a newer version</AlertTitle>
      <AlertDescription>
        <p className="wrap-anywhere">
          {newer
            ? `${newer.lastEdit.by} saved version ${newer.revision} on ${formatInstant(newer.lastEdit.at)}. `
            : null}
          Your text is still here and is not saved. Compare the two, and copy over what you want to
          keep.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={pagePath(workspace.id, pageId)}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open the newer version in a new tab
          </a>
          {newer ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onDiscard(newer);
                }}
              >
                <Undo2 aria-hidden data-icon="inline-start" />
                Discard my changes
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  onOverwrite(newer.revision);
                }}
              >
                <Save aria-hidden data-icon="inline-start" />
                Save over version {newer.revision}
              </Button>
            </>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}

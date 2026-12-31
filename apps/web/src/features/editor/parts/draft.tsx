import type { PageTextInput, SavePageInput } from "@company/shared";
import { cn } from "cn";
import { Save, Undo2 } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode, Ref } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { explainText } from "@/features/pages/model/wording";
import { codeOf } from "@/lib/api/refusal";
import { Autosave } from "@/lib/autosave";
import { formatInstant } from "@/lib/format/time";
import type { TextHandle } from "./text-editor.tsx";

/** Where someone writes: in the title, or at a place in the text. */
export type Caret = "title" | number;

export interface DraftHandle {
  read: () => PageTextInput;
  caret: () => Caret | null;
}

interface Version extends PageTextInput {
  revision: number;
  lastEdit: { by: { name: string }; at: string };
}

/**
 * Saves a title and a text while someone writes them, and goes on from what others save. `start` is
 * the version to show. Another one is another text to edit, with its own history to undo.
 */
export function useDraft<Saved extends Version>({
  newest,
  caret,
  send,
  onDraft,
}: {
  /** The newest version this window knows. */
  newest: Saved;
  /** Where someone starts. */
  caret: Caret | null;
  send: (input: SavePageInput, isLast: boolean) => Promise<Saved>;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
}) {
  const handle = useRef<DraftHandle>(null);
  // oxlint-disable-next-line react/refs -- it reads when it saves, never while rendering
  const [autosave] = useState(() => new Autosave(newest, () => handle.current?.read(), send));
  const state = useSyncExternalStore(autosave.subscribe, autosave.getState);
  const [start, setStart] = useState({ text: newest, caret });

  // Also once a save has ended, because a version that arrives during it has to wait.
  useEffect(() => {
    if (autosave.adopt(newest)) {
      setStart({ text: newest, caret: handle.current?.caret() ?? null });
    }
  }, [autosave, newest, state]);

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

  const discard = () => {
    if (autosave.adopt(newest, true)) {
      setStart({ text: newest, caret: null });
    }
  };
  return { handle, autosave, state, start, discard };
}

/** Why the last try was not saved, and what can be done about it. */
export function DraftNotice<Saved extends Version>({
  draft: { autosave, state, discard },
  newest,
  what,
  path,
  gone = null,
  whenGone,
}: {
  draft: ReturnType<typeof useDraft<Saved>>;
  newest: Saved;
  what: "page" | "issue";
  /** Where the newer version is. */
  path: string;
  /** Why nobody can open it any more, once this window has read that. */
  gone?: Error | null;
  /** What can still be done then. */
  whenGone?: ReactNode;
}) {
  const problem = gone ?? (state.kind === "failed" ? state.error : null);
  if (problem) {
    return (
      <div className="grid justify-items-start gap-2">
        <ErrorText>{explainText(problem, what)}</ErrorText>
        {codeOf(problem) === "not_found" ? whenGone : null}
      </div>
    );
  }
  switch (state.kind) {
    case "conflict":
      return (
        <Conflict
          newer={newest.revision > autosave.revision ? newest : null}
          path={path}
          onOverwrite={autosave.overwrite}
          onDiscard={discard}
        />
      );
    case "refused":
      return <ErrorText>{state.reason}</ErrorText>;
    default:
      return null;
  }
}

/** Saving over a newer version names that version, so one saved after it is never lost unseen. */
function Conflict({
  newer,
  path,
  onOverwrite,
  onDiscard,
}: {
  /** Null until it has loaded. */
  newer: Version | null;
  path: string;
  onOverwrite: (baseRevision: number) => void;
  onDiscard: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Someone saved a newer version</AlertTitle>
      <AlertDescription>
        <p className="wrap-anywhere">
          {newer
            ? `${newer.lastEdit.by.name} saved version ${newer.revision} on ${formatInstant(newer.lastEdit.at)}. `
            : null}
          Your text is still here and is not saved. Compare the two, and copy over what you want to
          keep.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={path}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open the newer version in a new tab
          </a>
          {newer ? (
            <>
              <Button variant="outline" size="sm" onClick={onDiscard}>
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

/** A title and a text to write in. Later changes to `start` do nothing. */
export function useTitleAndText(
  ref: Ref<DraftHandle>,
  start: PageTextInput,
  caret: Caret | null,
  /** Its title only stands in for one, so what someone types replaces it. */
  isUntitled = false,
) {
  const [title, setTitle] = useState(start.title);
  const titleBox = useRef<HTMLTextAreaElement>(null);
  const text = useRef<TextHandle>(null);
  useImperativeHandle(ref, () => ({
    read: () => ({
      title,
      body: text.current?.read() ?? start.body,
    }),
    caret: () =>
      document.activeElement === titleBox.current ? "title" : (text.current?.caret() ?? null),
  }));
  useEffect(() => {
    if (caret === "title") {
      // If the panel of Search goes away in this very moment, it has already queued giving the focus
      // back to its button. This must come after that.
      queueMicrotask(() => {
        titleBox.current?.focus();
        if (isUntitled) {
          titleBox.current?.select();
        }
      });
    } else if (caret !== null) {
      text.current?.focus(caret);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only where someone starts, then the caret is theirs
  }, []);
  return { title, setTitle, titleBox, text };
}

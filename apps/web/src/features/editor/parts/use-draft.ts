import type { PageTextInput, SavePageInput } from "@company/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Autosave } from "@/lib/autosave";

/** Where someone writes: in the title, or at a place in the text. */
export type Caret = "title" | number;

export interface DraftHandle {
  read: () => PageTextInput;
  caret: () => Caret | null;
}

export interface Version extends PageTextInput {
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

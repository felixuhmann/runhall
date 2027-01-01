import type { Editor, EditorEvents } from "@tiptap/core";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRewriteText } from "@/features/editor/api/mutations";
import { passageIn, replacePassage } from "@/features/editor/model/passage";
import { useShell } from "@/hooks/use-shell";

/** Asks for other words for what is selected. It closes when the text or the selection changes. */
export function useAskAi({
  editor,
  pageId,
  menu,
  onClose,
}: {
  editor: Editor;
  pageId: string;
  /** The key of the menu that this stands in. */
  menu: string;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const [passage] = useState(() => passageIn(editor.state));
  /** Where someone writes what they want. */
  const box = useRef<HTMLTextAreaElement>(null);
  const acceptButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController>(null);
  const { mutate, data, error, isPending, reset } = useRewriteText(workspace.id, pageId);

  const close = () => {
    onClose();
    editor.view.focus();
  };
  const run = (wanted: string) => {
    if (passage && wanted.trim() && !isPending) {
      request.current = new AbortController();
      mutate({
        text: passage.text,
        instruction: wanted.trim(),
        fits: (text) => replacePassage(editor.state, passage, text) !== null,
        signal: request.current.signal,
      });
    }
  };
  const accept = () => {
    const tr = passage && data && replacePassage(editor.state, passage, data.after);
    if (tr) {
      editor.view.dispatch(tr.scrollIntoView());
    }
    close();
  };
  const tellMenu = (what: "show" | "updatePosition") => {
    editor.view.dispatch(editor.state.tr.setMeta(menu, what));
  };

  const appear = useEffectEvent(() => {
    tellMenu("show");
    // Once the palette, if this was chosen there, gave the focus back to the text.
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
  });
  // The passage is only right for the text and the selection it was taken from.
  const follow = useEffectEvent(({ transaction }: EditorEvents["transaction"]) => {
    if (transaction.docChanged || transaction.selectionSet) {
      onClose();
    }
  });
  useEffect(() => {
    appear();
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
      request.current?.abort();
    };
  }, [editor]);

  const resize = useEffectEvent(() => {
    tellMenu("updatePosition");
    (data ? acceptButton : box).current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    resize();
  }, [data, error]);

  return {
    /** The words before and after. Absent until there is an answer. */
    proposal: passage ? data : undefined,
    error,
    isPending,
    box,
    acceptButton,
    run,
    reset,
    accept,
    close,
  };
}

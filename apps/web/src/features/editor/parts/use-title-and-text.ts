import type { PageTextInput } from "@company/shared";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import type { TextHandle } from "./text-editor.tsx";
import type { DraftHandle, Caret } from "./use-draft.ts";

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

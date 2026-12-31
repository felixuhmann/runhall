import type { Editor } from "@tiptap/core";
import { useEffect } from "react";
import { scrollerOf } from "@/features/editor/model/dom";

/** Opens a page where this window last left it. */
export function useScrollMemory(editor: Editor, pageId: string) {
  useEffect(() => {
    const scroller = editor.isDestroyed ? null : scrollerOf(editor.view.dom);
    if (!scroller) {
      return;
    }
    const key = `runhall-scroll-${pageId}`;
    scroller.scrollTop = Number(sessionStorage.getItem(key) ?? 0);
    const remember = () => {
      // Without its text the page is short and jumps to the top by itself.
      if (!editor.isDestroyed) {
        sessionStorage.setItem(key, String(Math.round(scroller.scrollTop)));
      }
    };
    scroller.addEventListener("scroll", remember, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", remember);
    };
  }, [editor, pageId]);
}

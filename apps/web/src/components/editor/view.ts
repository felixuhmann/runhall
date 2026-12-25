import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { z } from "zod";

const settings = z.object({
  isToolbarOpen: z.boolean(),
  isCompleting: z.boolean(),
});

export type View = z.output<typeof settings>;

const KEY = "runhall-editor";
const usual: View = {
  isToolbarOpen: true,
  isCompleting: true,
};

function stored(): View {
  try {
    return settings.parse(JSON.parse(localStorage.getItem(KEY) ?? ""));
  } catch {
    return usual;
  }
}

/** How this person likes to write, kept in this browser. */
export function useView() {
  const [view, setView] = useState(stored);
  const change = (next: (view: View) => Partial<View>) => {
    setView((now) => {
      const changed = { ...now, ...next(now) };
      localStorage.setItem(KEY, JSON.stringify(changed));
      return changed;
    });
  };
  return { view, change };
}

const isElement = (part: EventTarget): part is Element => "closest" in part;
const isNode = (part: EventTarget): part is Node => "parentElement" in part;

/** The element around an event or a place in the text. */
export function elementAt(part: EventTarget | null): Element | null {
  if (!part || isElement(part)) {
    return part;
  }
  return isNode(part) ? part.parentElement : null;
}

/** The part of the screen that scrolls the page. */
export function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  let next = element?.parentElement ?? null;
  while (next && getComputedStyle(next).overflowY !== "auto") {
    next = next.parentElement;
  }
  return next;
}

/** Opens a page where this window last left it. */
export function useScrollMemory(editor: Editor, name: string | undefined) {
  useEffect(() => {
    const scroller = editor.isDestroyed ? null : scrollerOf(editor.view.dom);
    if (!scroller || !name) {
      return;
    }
    const key = `runhall-scroll-${name}`;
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
  }, [editor, name]);
}

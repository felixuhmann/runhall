import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import { z } from "zod";

const settings = z.object({
  isToolbarOpen: z.boolean(),
  isFocused: z.boolean(),
  isTypewriter: z.boolean(),
  isCompleting: z.boolean(),
  zoom: z.number().min(0.8).max(1.4),
});

export type View = z.output<typeof settings>;

const KEY = "runhall-editor";
const usual: View = {
  isToolbarOpen: true,
  isFocused: false,
  isTypewriter: false,
  isCompleting: true,
  zoom: 1,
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

export const zoomed = (zoom: number, step: number) =>
  Math.min(1.4, Math.max(0.8, Math.round((zoom + step) * 10) / 10));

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

/** Keeps the line someone writes in at the middle of the screen. */
export function useTypewriter(editor: Editor, isOn: boolean) {
  useEffect(() => {
    if (!isOn) {
      return;
    }
    let frame = 0;
    const center = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const scroller = editor.isDestroyed ? null : scrollerOf(editor.view.dom);
        if (!scroller || !editor.view.hasFocus()) {
          return;
        }
        const { top, bottom } = editor.view.coordsAtPos(editor.state.selection.head);
        const box = scroller.getBoundingClientRect();
        scroller.scrollBy({ top: (top + bottom) / 2 - (box.top + box.height / 2) });
      });
    };
    editor.on("transaction", center);
    editor.on("focus", center);
    center();
    return () => {
      cancelAnimationFrame(frame);
      editor.off("transaction", center);
      editor.off("focus", center);
    };
  }, [editor, isOn]);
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

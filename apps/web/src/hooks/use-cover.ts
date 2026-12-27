import { useEffect } from "react";
import type { RefObject } from "react";

/**
 * While `isCovering`, only this panel can be reached, by pointer, keyboard and screen reader. It
 * stays where it is in the page. Afterwards the focus is back where it was. Toasts and dialogs that
 * open later stand above it and stay in reach.
 */
export function useCover(ref: RefObject<HTMLElement | null>, isCovering: boolean) {
  useEffect(() => {
    const panel = ref.current;
    if (!isCovering || !panel) {
      return;
    }
    const before = document.querySelector<HTMLElement>(":focus");
    const top = panel.closest("[data-slot=sheet-content], [data-slot=sidebar-wrapper]");
    const others: Array<Element> = [];
    for (let at: Element = panel; at !== top && at.parentElement; at = at.parentElement) {
      const around = [...at.parentElement.children];
      others.push(...around.filter((it) => it !== at && !it.hasAttribute("inert")));
    }
    for (const other of others) {
      other.setAttribute("inert", "");
    }
    if (!panel.contains(before)) {
      panel.focus();
    }
    return () => {
      for (const other of others) {
        other.removeAttribute("inert");
      }
      const { activeElement } = document;
      if (activeElement === document.body || activeElement === panel) {
        (before?.isConnected ? before : panel).focus();
      }
    };
  }, [ref, isCovering]);
}

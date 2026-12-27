import { useEffect } from "react";
import type { RefObject } from "react";

/**
 * While `isCovering`, only this panel can be reached, by pointer, keyboard and screen reader. It
 * stays where it is in the page, and keeps the focus when the button that had it goes. Afterwards the
 * focus is back where it was. Toasts and dialogs that open later stand above it and stay in reach.
 */
export function useCover(ref: RefObject<HTMLElement | null>, isCovering: boolean) {
  useEffect(() => {
    const panel = ref.current;
    if (!isCovering || !panel) {
      return;
    }
    const before = document.querySelector<HTMLElement>(":focus");
    const top = panel.closest("[data-slot=sheet-content], [data-slot=sidebar-wrapper]");
    const others = new Set<Element>();
    const path: Array<Element> = [];
    for (let at: Element = panel; at !== top && at.parentElement; at = at.parentElement) {
      path.push(at);
    }
    const cover = () => {
      for (const at of path) {
        for (const other of at.parentElement?.children ?? []) {
          if (other !== at && !other.hasAttribute("inert")) {
            other.setAttribute("inert", "");
            others.add(other);
          }
        }
      }
    };
    cover();
    if (!panel.contains(before)) {
      panel.focus();
    }
    // The page goes on changing around it, such as the sidebar in a window that gets narrow.
    const observer = new MutationObserver(() => {
      cover();
      if (document.activeElement === document.body) {
        panel.focus();
      }
    });
    observer.observe(panel, { childList: true, subtree: true });
    for (const { parentElement } of path) {
      if (parentElement) {
        observer.observe(parentElement, { childList: true });
      }
    }
    return () => {
      observer.disconnect();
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

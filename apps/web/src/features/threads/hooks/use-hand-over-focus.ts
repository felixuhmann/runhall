import { useLayoutEffect, useRef } from "react";
import type { FocusEvent } from "react";

/**
 * When a row with the focus goes away, the one after it gets the focus, or else the one before, or
 * else the whole list. A menu of the row keeps the focus until it has faded out, which can take
 * longer than the change that was chosen in it.
 */
export function useHandOverFocus() {
  const row = useRef<HTMLLIElement>(null);
  const focused = useRef<Element>(null);
  useLayoutEffect(() => {
    const item = row.current;
    return () => {
      const { activeElement } = document;
      if (item && (item.contains(activeElement) || activeElement === focused.current)) {
        const links = [...(item.parentElement?.querySelectorAll("a") ?? [])];
        const at = links.findIndex((link) => item.contains(link));
        (links[at + 1] ?? links[at - 1] ?? item.closest("nav"))?.focus();
      }
    };
  }, []);
  return {
    ref: row,
    /** Also from its menus, which stand elsewhere on the page. */
    onFocus: ({ target }: FocusEvent) => {
      focused.current = target;
    },
  };
}

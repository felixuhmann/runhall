import { useLayoutEffect, useRef } from "react";
import type { FocusEvent } from "react";

/**
 * For a box whose buttons go away once it is done, and the focus with them. The box then takes it, if
 * it was inside. Spread the result on the box.
 */
export function useFocusAfter(isDone: boolean) {
  const ref = useRef<HTMLElement>(null);
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (isDone && hadFocus.current && document.activeElement === document.body) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [isDone]);
  return {
    ref,
    tabIndex: -1,
    onFocus: () => {
      hadFocus.current = true;
    },
    onBlur: ({ relatedTarget }: FocusEvent) => {
      hadFocus.current &&= relatedTarget === null;
    },
  };
}

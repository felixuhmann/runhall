import type { Thread } from "@company/shared";
import { useState } from "react";
import type { FocusEvent, SyntheticEvent } from "react";
import { inOrder } from "@/features/threads/model/threads";

/**
 * Every row stays where it is while someone uses the list. Otherwise something elsewhere would move
 * another thread under the pointer, and a row that moves loses the focus.
 */
export function useHeldOrder(threads: Array<Thread>, isInUse: boolean, isFixed: boolean) {
  const [held, setHeld] = useState<Array<string> | null>(null);
  const shown = inOrder(threads, held, isFixed);
  if (isInUse && held?.length !== shown.length) {
    setHeld(shown.map(({ id }) => id));
  } else if (!isInUse && held) {
    setHeld(null);
  }
  return shown;
}

/** Whether someone points at the list, moves through it by keyboard or has a menu of it open. */
export function useInUse() {
  const [isInUse, setIsInUse] = useState(false);
  const look = ({ currentTarget }: SyntheticEvent, isPointedAt: boolean) => {
    setIsInUse(
      isPointedAt ||
        currentTarget.querySelector(":focus-visible, [aria-haspopup][aria-expanded=true]") !== null,
    );
  };
  return {
    isInUse,
    onPointerEnter: (event: SyntheticEvent) => {
      look(event, true);
    },
    onPointerLeave: (event: SyntheticEvent) => {
      look(event, false);
    },
    onFocus: (event: FocusEvent) => {
      look(event, event.currentTarget.matches(":hover"));
    },
    onBlur: (event: FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        look(event, event.currentTarget.matches(":hover"));
      }
    },
  };
}

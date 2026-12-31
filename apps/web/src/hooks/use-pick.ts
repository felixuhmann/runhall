import { useState } from "react";

/**
 * What someone picks from a list or a box that opens. `seen` is the value when it opened, also when
 * it changed since, and only something else than that is a change.
 */
export function usePick<Value>(
  value: Value,
  onChange: (to: Value, from: Value) => void,
  onOpen?: () => void,
) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  return {
    isOpen,
    seen,
    onOpenChange: (next: boolean) => {
      setIsOpen(next);
      if (next) {
        setSeen(value);
        onOpen?.();
      }
    },
    close: () => {
      setIsOpen(false);
    },
    choose: (next: Value) => {
      setIsOpen(false);
      if (next !== seen) {
        onChange(next, seen);
      }
    },
  };
}

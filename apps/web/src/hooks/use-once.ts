import { useRef } from "react";

/**
 * Runs what starts a change, but not again before the change has said that it is on its way. It says
 * so one timeout later, and until then a second click or Enter would start it twice.
 */
export function useOnce() {
  const isStarting = useRef(false);
  /** Returns whether it ran. */
  return (start: () => void) => {
    if (isStarting.current) {
      return false;
    }
    isStarting.current = true;
    // The timeout of the change comes after the first of these two and before the second.
    setTimeout(() => {
      setTimeout(() => {
        isStarting.current = false;
      });
    });
    start();
    return true;
  };
}

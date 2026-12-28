import { useEffect, useRef } from "react";

/** Whether what asked for something is still on the screen when the answer comes. */
export function useIsShown() {
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  return isShown;
}

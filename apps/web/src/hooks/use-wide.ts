import { useSyncExternalStore } from "react";

const wide = matchMedia("(min-width: 1024px)");

const subscribe = (onChange: () => void) => {
  wide.addEventListener("change", onChange);
  return () => {
    wide.removeEventListener("change", onChange);
  };
};

/** Whether there is room for a panel on both sides of what is open. */
export const useIsWide = () => useSyncExternalStore(subscribe, () => wide.matches);

import { useEffect, useEffectEvent } from "react";

const TEXT = "input, textarea, select, [contenteditable]:not([contenteditable=false])";
const OVERLAY = ":is([role=dialog], [role=alertdialog], [role=menu], [role=listbox])[data-open]";

/**
 * Single keys, such as `c`, for as long as a screen is there. They are left alone while someone writes,
 * while a menu or a dialog is open, and together with Command, Control or Alt.
 */
export function useKeys(keys: Record<string, () => void>) {
  const press = useEffectEvent((event: KeyboardEvent) => {
    const run = keys[event.key];
    if (
      !run ||
      event.defaultPrevented ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      document.activeElement?.closest(TEXT) ||
      document.querySelector(OVERLAY)
    ) {
      return;
    }
    event.preventDefault();
    run();
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      press(event);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
}

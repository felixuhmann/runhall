import { useState } from "react";

/** In pixels, for the rail and the panel together. */
export const SIDEBAR_WIDTH = { default: 316, min: 280, max: 560 };

const KEY = "sidebar-width";

export const clampWidth = (width: number) =>
  Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)));

function savedWidth(): number {
  try {
    return clampWidth(Number(localStorage.getItem(KEY)) || SIDEBAR_WIDTH.default);
  } catch {
    return SIDEBAR_WIDTH.default;
  }
}

/** Remembered in this browser, unless it stores nothing. */
export function useSidebarWidth() {
  const [width, setWidth] = useState(savedWidth);
  const change = (next: number) => {
    const clamped = clampWidth(next);
    setWidth(clamped);
    try {
      localStorage.setItem(KEY, String(clamped));
    } catch {
      // A private window may refuse. The width then lasts until the next load.
    }
  };
  return [width, change] as const;
}

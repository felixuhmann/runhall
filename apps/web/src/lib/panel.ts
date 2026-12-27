import { useState } from "react";

interface Limits {
  /** What this browser remembers it by. */
  name: string;
  /** In pixels, like the other two. */
  width: number;
  min: number;
  max: number;
}

/** The rail and the panel beside it together. */
export const SIDEBAR: Limits = { name: "sidebar", width: 316, min: 280, max: 560 };
export const THREADS: Limits = { name: "threads", width: 288, min: 240, max: 480 };

function recall(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A private window may refuse. The panel then stays like this until the next load.
  }
}

export type Panel = ReturnType<typeof usePanel>;

/** How wide a panel is and whether it is open. This browser remembers both. */
export function usePanel({ name, width: usual, min, max }: Limits) {
  const clamp = (width: number) => Math.round(Math.min(max, Math.max(min, width)));
  const [width, setWidth] = useState(() => clamp(Number(recall(`${name}-width`)) || usual));
  const [isOpen, setIsOpen] = useState(() => recall(`${name}-open`) !== "false");
  return {
    min,
    max,
    width,
    resize: (next: number) => {
      setWidth(clamp(next));
      remember(`${name}-width`, String(clamp(next)));
    },
    isOpen,
    setIsOpen: (next: boolean) => {
      setIsOpen(next);
      remember(`${name}-open`, String(next));
    },
  };
}

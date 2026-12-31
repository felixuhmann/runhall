import { useCallback, useState } from "react";
import { flushSync } from "react-dom";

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
/** Starts with about half of what the left panel leaves. */
export const COMPUTER: Limits = {
  name: "computer",
  width: window.innerWidth * 0.4,
  min: 280,
  max: Infinity,
};

export const ROUTINE: Limits = { name: "routine", width: 390, min: 300, max: 640 };

/** What stays for the chat, however wide the panels beside it were made. */
export const CHAT_PX = 400;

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

/**
 * How wide a panel is and whether it is open. This browser remembers both. Where `space` is set on
 * the element around the panel, at least `beside` pixels of it stay for the rest. The panel then
 * shows narrower than it was made, and gets its own width back in a wider window.
 */
export function usePanel({ name, width: usual, min, max }: Limits, beside = CHAT_PX) {
  // Never more than the window. Starting too wide, the sidebar would glide to its width.
  const [room, setRoom] = useState(() => window.innerWidth);
  const [wanted, setWanted] = useState(() => Number(recall(`${name}-width`)) || usual);
  const [isOpen, setIsOpen] = useState(() => recall(`${name}-open`) !== "false");
  const most = Math.max(min, Math.min(max, Math.floor(room - beside)));
  const clamp = (width: number) => Math.round(Math.min(most, Math.max(min, width)));
  const space = useCallback((element: HTMLElement | null) => {
    if (!element) {
      return;
    }
    const measure = () => {
      setRoom(element.clientWidth);
    };
    // Before the first paint, so that it never shows too wide.
    measure();
    const observer = new ResizeObserver(() => {
      flushSync(measure);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const changeIsOpen = useCallback(
    (next: boolean) => {
      setIsOpen(next);
      remember(`${name}-open`, String(next));
    },
    [name],
  );
  return {
    space,
    min,
    /** Whether the rest keeps its pixels beside the panel at its narrowest. */
    hasRoom: room - beside >= min,
    /** The most there is room for. */
    max: most,
    width: clamp(wanted),
    resize: (next: number) => {
      setWanted(clamp(next));
      remember(`${name}-width`, String(clamp(next)));
    },
    isOpen,
    setIsOpen: changeIsOpen,
  };
}

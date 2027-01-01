import { useState } from "react";

/** Whether the computer fills the window. Someone who takes over needs the room. */
const usualSize = { watching: false, control: true };

/** The size of the panel, for someone who watches and for someone who has control. */
export function useFullScreen(hasControl: boolean) {
  const [isFullWith, setIsFullWith] = useState(usualSize);
  const mode = hasControl ? "control" : "watching";
  const isFull = isFullWith[mode];
  if (!hasControl && !isFullWith.control) {
    // The next takeover opens in full screen again.
    setIsFullWith({ ...isFullWith, control: usualSize.control });
  }
  const toggle = () => {
    setIsFullWith({ ...isFullWith, [mode]: !isFull });
  };
  return { isFull, toggle };
}

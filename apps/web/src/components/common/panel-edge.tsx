import { cn } from "cn";
import { useRef } from "react";
import type { KeyboardEvent } from "react";
import type { Panel } from "@/hooks/use-panel";

/** A press that moves less than this is a click. */
const DRAG_PX = 3;
const KEY_PX = 16;

/**
 * The edge of a panel, inside the panel. Dragging it or the arrow keys change the width. A click or
 * Enter hides the panel, and shows it again where the edge stays.
 */
export function PanelEdge({
  label,
  side,
  panel: { width, min, max, resize, isOpen, setIsOpen },
}: {
  /** What the panel holds, such as `threads`. */
  label: string;
  /** Where the panel stands. */
  side: "left" | "right";
  panel: Panel;
}) {
  const drag = useRef<{ x: number; width: number; hasMoved: boolean } | null>(null);
  const hasDragged = useRef(false);
  const direction = side === "left" ? 1 : -1;
  const end = () => {
    drag.current = null;
    delete document.body.dataset.panelResizing;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: width - KEY_PX * direction,
      ArrowRight: width + KEY_PX * direction,
      Home: min,
      End: max,
    }[event.key];
    if (event.key === "Enter") {
      setIsOpen(!isOpen);
    } else if (next !== undefined && isOpen) {
      event.preventDefault();
      resize(next);
    }
  };
  return (
    <div
      role="separator"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the arrow keys move it
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`Width of ${label}`}
      aria-valuenow={isOpen ? width : 0}
      aria-valuemin={isOpen ? min : 0}
      aria-valuemax={max}
      title={isOpen ? "Drag to resize, click to hide" : `Show ${label}`}
      className={cn(
        "absolute inset-y-0 z-20 w-4 cursor-ew-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 hover:after:bg-sidebar-border focus-visible:after:bg-sidebar-ring max-md:hidden",
        side === "left" ? "-right-2" : "-left-2",
      )}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        hasDragged.current = false;
        if (isOpen && event.button === 0) {
          drag.current = { x: event.clientX, width, hasMoved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerMove={(event) => {
        const { current } = drag;
        if (!current) {
          return;
        }
        const moved = event.clientX - current.x;
        if (!current.hasMoved && Math.abs(moved) < DRAG_PX) {
          return;
        }
        current.hasMoved = true;
        hasDragged.current = true;
        document.body.dataset.panelResizing = "";
        resize(current.width + moved * direction);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClick={() => {
        if (!hasDragged.current) {
          setIsOpen(!isOpen);
        }
      }}
    />
  );
}

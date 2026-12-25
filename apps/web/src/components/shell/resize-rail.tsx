import { useRef } from "react";
import { SidebarRail, useSidebar } from "@/components/ui/sidebar";

/** A press that moves less than this is a click. */
const DRAG_PX = 3;

/** The edge of the sidebar. Dragging it changes the width, and a click hides or shows the panel. */
export function ResizeRail({
  width,
  onWidthChange,
}: {
  width: number;
  onWidthChange: (width: number) => void;
}) {
  const { state, toggleSidebar } = useSidebar();
  const drag = useRef<{ x: number; width: number; hasMoved: boolean } | null>(null);
  const hasDragged = useRef(false);
  const end = () => {
    drag.current = null;
    delete document.body.dataset.sidebarResizing;
  };
  return (
    <SidebarRail
      title={state === "expanded" ? "Drag to resize, click to hide" : "Show sidebar"}
      onPointerDown={(event) => {
        hasDragged.current = false;
        if (state === "expanded" && event.button === 0) {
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
        document.body.dataset.sidebarResizing = "";
        onWidthChange(current.width + moved);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onClick={() => {
        if (!hasDragged.current) {
          toggleSidebar();
        }
      }}
    />
  );
}

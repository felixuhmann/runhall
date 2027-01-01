import type { DragEvent } from "react";
import { sideAt } from "@/features/pages/model/drop";
import type { Side } from "@/features/pages/model/tree";

/** A page on its way, and the row it is over. */
export interface Drag {
  pageId: string;
  over: { id: string; side: Side } | null;
}

/** What every row of the tree shares. */
export interface Tree {
  workspaceId: string;
  drag: Drag | null;
  setDrag: (drag: Drag | null) => void;
  canDropOn: (targetId: string) => boolean;
  drop: (targetId: string, side: Side) => void;
  isCreating: boolean;
  createBelow: (parentId: string) => void;
}

/** What makes the row of a page move, and take another one. `onInside` runs when one lands inside. */
export function usePageDrag(tree: Tree, id: string, isExpanded: boolean, onInside: () => void) {
  const { workspaceId, drag, setDrag, canDropOn, drop } = tree;
  const sideOf = ({ currentTarget, clientY }: DragEvent) => {
    const { top, height } = currentTarget.getBoundingClientRect();
    return sideAt((clientY - top) / height, isExpanded);
  };
  return {
    isDragged: drag?.pageId === id,
    /** Where a page goes that someone drops now. */
    mark: drag?.over?.id === id ? drag.over.side : undefined,
    row: {
      // Home stays where it is.
      draggable: id !== workspaceId,
      onDragStart: ({ dataTransfer }: DragEvent) => {
        // Dropped into a text, it becomes a link that follows the title.
        dataTransfer.setData("text/html", `<a data-page="${id}"></a>`);
        setDrag({ pageId: id, over: null });
      },
      onDragEnd: () => {
        setDrag(null);
      },
      onDragOver: (event: DragEvent) => {
        if (!drag || !canDropOn(id)) {
          return;
        }
        event.preventDefault();
        const side = sideOf(event);
        if (drag.over?.id !== id || drag.over.side !== side) {
          setDrag({ ...drag, over: { id, side } });
        }
      },
      onDragLeave: () => {
        if (drag?.over?.id === id) {
          setDrag({ ...drag, over: null });
        }
      },
      onDrop: (event: DragEvent) => {
        if (!canDropOn(id)) {
          return;
        }
        event.preventDefault();
        const side = sideOf(event);
        if (side === "inside") {
          onInside();
        }
        drop(id, side);
      },
    },
  };
}

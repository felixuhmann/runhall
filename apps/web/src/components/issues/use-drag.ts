import type { ArrangedGroup, IssueSummary } from "@company/shared";
import { useState } from "react";
import type { DragEvent } from "react";

interface Drag {
  /** As it was when someone took hold of it. */
  issue: IssueSummary;
  from: string;
  over: { group: string; mark: Mark | null } | null;
}
/** The line above or below an issue where the dragged one would land. */
interface Mark {
  id: string;
  side: "above" | "below";
}

/** The upper half of a row or a card means above it, and the lower half below. */
function markAt({ clientX, clientY }: DragEvent): Mark | null {
  const item = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-row]");
  if (!item?.dataset.row) {
    return null;
  }
  const { top, height } = item.getBoundingClientRect();
  return { id: item.dataset.row, side: clientY < top + height / 2 ? "above" : "below" };
}

/** Dragging one issue into a group, and with the order by hand to a place in it. */
export function useDrag({
  hasPlaces,
  canDrop,
  onDrop,
}: {
  hasPlaces: boolean;
  canDrop: (issue: IssueSummary, from: string, to: ArrangedGroup) => boolean;
  onDrop: (issue: IssueSummary, from: string, to: ArrangedGroup, index: number) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  return {
    dragged: drag?.issue.id,
    over: drag?.over,
    item: (issue: IssueSummary, from: string, link: string) => ({
      draggable: true,
      onDragStart: ({ dataTransfer }: DragEvent) => {
        // Dropped into a text, it is a link.
        dataTransfer.setData("text/plain", link);
        setDrag({ issue, from, over: null });
      },
      onDragEnd: () => {
        setDrag(null);
      },
    }),
    group: (to: ArrangedGroup) => ({
      onDragOver: (event: DragEvent) => {
        if (!drag || !canDrop(drag.issue, drag.from, to)) {
          return;
        }
        event.preventDefault();
        const mark = hasPlaces ? markAt(event) : null;
        const { over } = drag;
        if (
          over?.group !== to.key ||
          over.mark?.id !== mark?.id ||
          over.mark?.side !== mark?.side
        ) {
          setDrag({ ...drag, over: { group: to.key, mark } });
        }
      },
      onDragLeave: ({ currentTarget, clientX, clientY }: DragEvent) => {
        // Going over something inside the group counts as leaving it too.
        if (drag?.over && !currentTarget.contains(document.elementFromPoint(clientX, clientY))) {
          setDrag({ ...drag, over: null });
        }
      },
      onDrop: (event: DragEvent) => {
        if (!drag || !canDrop(drag.issue, drag.from, to)) {
          return;
        }
        event.preventDefault();
        setDrag(null);
        const mark = markAt(event);
        const at = mark ? to.issues.findIndex(({ id }) => id === mark.id) : -1;
        const own = to.issues.findIndex(({ id }) => id === drag.issue.id);
        // Counted without the dragged one, which leaves its place.
        const index = mark ? at + (mark.side === "below" ? 1 : 0) : to.issues.length;
        onDrop(drag.issue, drag.from, to, own !== -1 && own < index ? index - 1 : index);
      },
    }),
  };
}
export type Dragging = ReturnType<typeof useDrag>;

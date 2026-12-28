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

/**
 * Above the first one whose middle is further down, wherever in the group that is, or below the last.
 * On the header it is the first of all, also when that is scrolled out of sight.
 */
function markAt({ currentTarget, clientY }: DragEvent): Mark | null {
  const rows = [...currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
  const header = currentTarget.firstElementChild?.getBoundingClientRect();
  const isOnHeader = header !== undefined && clientY < header.bottom;
  const next = rows.find((row) => {
    const { top, height } = row.getBoundingClientRect();
    return isOnHeader || clientY < top + height / 2;
  });
  const id = (next ?? rows.at(-1))?.dataset.row;
  return id ? { id, side: next ? "above" : "below" } : null;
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

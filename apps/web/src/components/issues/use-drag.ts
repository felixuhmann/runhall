import { useState } from "react";
import type { DragEvent } from "react";

interface Drag<Item> {
  /** As it was when someone took hold of it. */
  item: Item;
  from: string;
  over: { group: string; mark: Mark | null } | null;
}
/** The line above or below another one where the dragged one would land. */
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

/** Dragging an item, such as an issue, into a group, and with an order by hand to a place in it. */
export function useDrag<Item extends { id: string }, Group extends { key: string }>({
  placesIn,
  canDrop,
  onDrop,
}: {
  /** The items of a group in their order by hand. Null without such an order. */
  placesIn: ((group: Group) => Array<Item>) | null;
  canDrop: (item: Item, from: string, to: Group) => boolean;
  /** Without an order by hand `index` says nothing. */
  onDrop: (item: Item, from: string, to: Group, index: number) => void;
}) {
  const [drag, setDrag] = useState<Drag<Item> | null>(null);
  return {
    dragged: drag?.item.id,
    over: drag?.over,
    item: (item: Item, from: string, link: string) => ({
      draggable: true,
      onDragStart: ({ dataTransfer }: DragEvent) => {
        // Dropped into a text, it is a link.
        dataTransfer.setData("text/plain", link);
        setDrag({ item, from, over: null });
      },
      onDragEnd: () => {
        setDrag(null);
      },
    }),
    group: (to: Group) => ({
      onDragOver: (event: DragEvent) => {
        if (!drag || !canDrop(drag.item, drag.from, to)) {
          return;
        }
        event.preventDefault();
        const mark = placesIn ? markAt(event) : null;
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
        if (!drag || !canDrop(drag.item, drag.from, to)) {
          return;
        }
        event.preventDefault();
        setDrag(null);
        const mark = markAt(event);
        const places = placesIn?.(to) ?? [];
        const at = mark ? places.findIndex(({ id }) => id === mark.id) : -1;
        const own = places.findIndex(({ id }) => id === drag.item.id);
        // Counted without the dragged one, which leaves its place.
        const index = mark ? at + (mark.side === "below" ? 1 : 0) : places.length;
        onDrop(drag.item, drag.from, to, own !== -1 && own < index ? index - 1 : index);
      },
    }),
  };
}
export type Dragging<Item extends { id: string }, Group extends { key: string }> = ReturnType<
  typeof useDrag<Item, Group>
>;

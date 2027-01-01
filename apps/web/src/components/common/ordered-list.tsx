import { cn } from "cn";
import { ArrowDown, ArrowUp, GripVertical, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useDrag } from "@/hooks/use-drag";

interface Named {
  id: string;
  name: string;
}

/** What a team names and orders. Everyone sees it, and `canEdit` says who changes it. */
// oxlint-disable-next-line max-lines-per-function -- the menu of a row would take eight things from this list alone.
export function OrderedList<Item extends Named>({
  label,
  items,
  isPending,
  canEdit,
  onOrder,
  onRename,
  onDelete,
  isKept = false,
  more,
  children,
}: {
  label: string;
  items: Array<Item>;
  isPending: boolean;
  canEdit: boolean;
  /** Gets the IDs as they were and as they are to be. */
  onOrder: (from: Array<string>, to: Array<string>) => void;
  onRename: (item: Item) => void;
  onDelete: (item: Item) => void;
  /** Whether nothing can be deleted. */
  isKept?: boolean;
  /** Further entries of the menu of a row. */
  more?: (item: Item) => ReactNode;
  children: (item: Item) => ReactNode;
}) {
  const move = ({ id }: Item, index: number) => {
    const from = items.map((item) => item.id);
    onOrder(from, from.filter((other) => other !== id).toSpliced(index, 0, id));
  };
  const group = { key: label };
  const drag = useDrag<Item, typeof group>({
    placesIn: () => items,
    canDrop: () => !isPending,
    onDrop: (item, _from, _to, index) => {
      move(item, index);
    },
  });
  return (
    <ol
      aria-label={label}
      className={cn("divide-y border-y text-sm", isPending && "opacity-50")}
      {...drag.group(group)}
    >
      {items.map((item, index) => {
        const { id, name } = item;
        const mark = drag.over?.mark?.id === id ? drag.over.mark.side : null;
        return (
          <li
            key={id}
            data-row={id}
            {...(canEdit ? drag.item(item, group.key, name) : null)}
            className={cn(
              "relative flex min-h-11 items-center gap-3",
              drag.dragged === id && "opacity-50",
              mark && "before:absolute before:inset-x-0 before:h-0.5 before:bg-ring",
              mark === "above" && "before:-top-px",
              mark === "below" && "before:-bottom-px",
            )}
          >
            {canEdit ? (
              <GripVertical
                aria-hidden
                className="size-4 shrink-0 cursor-grab text-muted-foreground"
              />
            ) : null}
            {children(item)}
            {canEdit ? (
              <RowMenu name={name}>
                <DropdownMenuItem
                  onClick={() => {
                    onRename(item);
                  }}
                >
                  <Pencil />
                  Rename
                </DropdownMenuItem>
                {more?.(item)}
                <DropdownMenuItem
                  disabled={index === 0}
                  onClick={() => {
                    move(item, index - 1);
                  }}
                >
                  <ArrowUp />
                  Move up
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={index === items.length - 1}
                  onClick={() => {
                    move(item, index + 1);
                  }}
                >
                  <ArrowDown />
                  Move down
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  disabled={isKept}
                  onClick={() => {
                    onDelete(item);
                  }}
                >
                  <Trash2 />
                  Delete
                </DropdownMenuItem>
              </RowMenu>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

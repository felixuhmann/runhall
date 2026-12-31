import { cn } from "cn";
import { useState } from "react";
import type { KeyboardEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PanelProps } from "./panel-props.ts";

const MOST = 10;
const inGrid = (value: number) => Math.min(MOST, Math.max(1, value));
const steps = new Map<string, readonly [number, number]>([
  ["ArrowRight", [0, 1]],
  ["ArrowLeft", [0, -1]],
  ["ArrowDown", [1, 0]],
  ["ArrowUp", [-1, 0]],
]);

export function TableDialog({ session: { editor }, onClose }: PanelProps) {
  const [{ rows, cols }, setSize] = useState({ rows: 3, cols: 3 });
  const insert = () => {
    onClose();
    editor.chain().focus().insertTable({ rows, cols }).run();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = steps.get(event.key);
    if (step) {
      event.preventDefault();
      setSize({ rows: inGrid(rows + step[0]), cols: inGrid(cols + step[1]) });
    }
    if (event.key === "Enter") {
      event.preventDefault();
      insert();
    }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Insert a table</DialogTitle>
          <DialogDescription>
            Pick its size with the pointer or the arrow keys. The first row is the header.
          </DialogDescription>
        </DialogHeader>
        <button
          type="button"
          aria-label={`Insert ${rows} rows and ${cols} columns`}
          className="mx-auto grid w-fit grid-cols-10 gap-1 rounded-lg border p-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onKeyDown={onKeyDown}
          onClick={insert}
        >
          {Array.from({ length: MOST * MOST }, (_, index) => {
            const [row, col] = [Math.floor(index / MOST) + 1, (index % MOST) + 1];
            return (
              <span
                key={index}
                className={cn(
                  "size-5 rounded-sm border",
                  row <= rows && col <= cols ? "border-primary bg-primary/80" : "bg-muted/40",
                )}
                onPointerEnter={() => {
                  setSize({ rows: row, cols: col });
                }}
              />
            );
          })}
        </button>
        <p role="status" className="text-center text-sm text-muted-foreground tabular-nums">
          {rows} × {cols}
        </p>
      </DialogContent>
    </Dialog>
  );
}

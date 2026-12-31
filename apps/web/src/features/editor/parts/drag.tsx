import type { Editor } from "@tiptap/core";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { cn } from "cn";
import { GripVertical, Plus } from "lucide-react";
import { useCallback, useRef } from "react";
import { Hint } from "@/components/common/hint";
import { IconButton } from "@/components/common/icon-button";
import { buttonVariants } from "@/components/ui/button";

/** Beside the block under the pointer, where the window has room. The keyboard moves blocks too. */
export function BlockHandle({ editor }: { editor: Editor }) {
  const end = useRef(0);
  const onNodeChange = useCallback(
    ({ node, pos }: { node: { nodeSize: number } | null; pos: number }) => {
      end.current = node ? pos + node.nodeSize : 0;
    },
    [],
  );
  return (
    <DragHandle editor={editor} className="hidden pr-1 xl:block" onNodeChange={onNodeChange}>
      <div className="flex">
        <IconButton
          size="icon-xs"
          tabIndex={-1}
          label="Add a block below"
          className="text-muted-foreground"
          onClick={() => {
            editor
              .chain()
              .insertContentAt(end.current, { type: "paragraph" })
              .focus(end.current + 1)
              .insertContent("/")
              .run();
          }}
        >
          <Plus aria-hidden />
        </IconButton>
        {/* No button, because Firefox drags nothing that starts on one. */}
        <Hint label="Drag to move">
          <div
            className={cn(
              buttonVariants({ variant: "ghost", size: "icon-xs" }),
              "cursor-grab text-muted-foreground active:cursor-grabbing",
            )}
          >
            <GripVertical aria-hidden />
          </div>
        </Hint>
      </div>
    </DragHandle>
  );
}

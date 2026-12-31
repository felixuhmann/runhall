import { useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { ListTree } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { elementAt } from "@/features/editor/model/dom";
import { headingsOf } from "@/features/editor/model/headings";
import type { PanelProps } from "./panel-props.ts";

/** The headings of the page, to jump to. */
export function OutlinePanel({ session: { editor }, onClose }: PanelProps) {
  const headings = useEditorState({ editor, selector: ({ editor: now }) => headingsOf(now) });
  return (
    <Sheet open onOpenChange={onClose}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Outline</SheetTitle>
          <SheetDescription>The headings of this page.</SheetDescription>
        </SheetHeader>
        {headings.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListTree />
              </EmptyMedia>
              <EmptyTitle>No headings yet</EmptyTitle>
              <EmptyDescription>Type / and choose a heading. It shows up here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <nav aria-label="Outline" className="grid gap-0.5 overflow-y-auto px-2 pb-4">
            {headings.map(({ level, words, pos }) => (
              <Button
                key={pos}
                variant="ghost"
                className={cn("justify-start", level > 1 && "font-normal")}
                style={{ paddingInlineStart: `${(level - 1) * 0.75 + 0.625}rem` }}
                onClick={() => {
                  onClose();
                  editor.commands.focus(pos + 1);
                  elementAt(editor.view.nodeDOM(pos))?.scrollIntoView({ block: "center" });
                }}
              >
                <span className="truncate">{words}</span>
              </Button>
            ))}
          </nav>
        )}
      </SheetContent>
    </Sheet>
  );
}

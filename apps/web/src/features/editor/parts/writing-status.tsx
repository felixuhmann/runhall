import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { Sparkles } from "lucide-react";
import { Toggle } from "@/components/ui/toggle";
import type { Session } from "./command.ts";
import { COMMANDS } from "./commands.ts";

function countWords(editor: Editor) {
  const { doc, selection } = editor.state;
  const count = (from: number, to: number) =>
    doc.textBetween(from, to, " ", " ").match(/\S+/gu)?.length ?? 0;
  return { all: count(0, doc.content.size), chosen: count(selection.from, selection.to) };
}

const words = (count: number) => `${count.toLocaleString("en")} ${count === 1 ? "word" : "words"}`;

/** Stands below the text: how many words it has, and whether AI suggests how it goes on. */
export function WritingStatus({ session }: { session: Session }) {
  const { editor, view } = session;
  const { all, chosen } = useEditorState({
    editor,
    selector: ({ editor: now }) => countWords(now),
  });
  return (
    <footer className="sticky bottom-0 z-10 mt-auto -mb-16 flex h-9 items-center justify-between gap-4 bg-background text-xs text-muted-foreground tabular-nums">
      <span>
        {words(all)}
        {chosen > 0 ? ` (${chosen.toLocaleString("en")} selected)` : null}
      </span>
      <Toggle
        size="sm"
        className="h-6 gap-1.5 rounded-full px-2 text-xs"
        pressed={view.isCompleting}
        title={
          view.isCompleting
            ? "AI suggests how to go on when you pause. Tab accepts."
            : "AI suggests nothing while you write."
        }
        onPressedChange={() => {
          COMMANDS.completion.run(session);
        }}
      >
        <Sparkles aria-hidden className={cn("size-3", view.isCompleting && "text-completing")} />
        {view.isCompleting ? "AI on" : "AI off"}
      </Toggle>
    </footer>
  );
}

import type { Editor } from "@tiptap/core";
import { keydownHandler } from "@tiptap/pm/keymap";
import { EditorContent, useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { Command as CommandIcon, Sparkles } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import type { Ref } from "react";
import { createPortal } from "react-dom";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { Completion } from "@/features/editor/model/completion";
import { elementAt } from "@/features/editor/model/dom";
import { liveLinkWithSpace } from "@/features/editor/model/schema";
import { Search } from "@/features/editor/model/search";
import { PageRelations } from "@/features/pages/parts/page-relations";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { useShell } from "@/hooks/use-shell";
import { AskAi, AskAiButton } from "./ask-ai.tsx";
import { SELECTION_MENU, SelectionMenu, TableMenu } from "./bubble.tsx";
import { CommandPalette } from "./command-palette.tsx";
import { COMMANDS, allCommands } from "./commands.ts";
import type { Panel, Session } from "./commands.ts";
import { BlockHandle } from "./drag.tsx";
import { FindBar } from "./find.tsx";
import { ImageDialog } from "./image-dialog.tsx";
import { keyText } from "./keys.tsx";
import { LinkCard } from "./link-card.tsx";
import { LinkDialog } from "./link-dialog.tsx";
import { OutlinePanel } from "./outline-panel.tsx";
import { ShortcutsPanel } from "./shortcuts-panel.tsx";
import { SlashMenu } from "./slash.tsx";
import { TableDialog } from "./table-dialog.tsx";
import { useTextEditor } from "./text-editor.tsx";
import type { TextHandle } from "./text-editor.tsx";
import { Toolbar } from "./toolbar.tsx";
import { useCompletion } from "./use-completion.ts";
import { useScrollMemory } from "./use-scroll-memory.ts";

const extensions = [Search, Completion];

function countWords(editor: Editor) {
  const { doc, selection } = editor.state;
  const count = (from: number, to: number) =>
    doc.textBetween(from, to, " ", " ").match(/\S+/gu)?.length ?? 0;
  return { all: count(0, doc.content.size), chosen: count(selection.from, selection.to) };
}

const words = (count: number) => `${count.toLocaleString("en")} ${count === 1 ? "word" : "words"}`;

/** The text of a page with everything around it that helps to write it. */
export function RichText({
  ref,
  start,
  session: outer,
  pageId,
  tools,
  panel,
  onEdit,
}: {
  ref: Ref<TextHandle>;
  /** The Markdown to begin with, which `readMarkdown` accepts. */
  start: string;
  session: Omit<Session, "editor" | "addPage">;
  panel: Panel | null;
  pageId: string;
  /** Where the toolbar and the search in the text stand. */
  tools: HTMLElement | null;
  onEdit: () => void;
}) {
  const { workspace } = useShell();
  const { create } = useNewPage(workspace.id);
  const toolbar = useRef<HTMLDivElement>(null);

  const { editor, openLink, openLinkAtCaret } = useTextEditor({
    ref,
    start,
    extensions,
    // Blocks can be dropped in the space beside the text too, straight below their handle.
    className: "min-h-[30vh] pb-16 xl:-mt-4 xl:-ml-16 xl:pt-4 xl:pl-16",
    onEdit,
  });
  const addPage = () => {
    create(pageId, (id) => {
      editor
        .chain()
        .focus()
        .insertContent(liveLinkWithSpace({ kind: "page", id }))
        .run();
    });
  };
  const session: Session = { ...outer, editor, addPage };
  const { open, view } = session;
  useScrollMemory(editor, pageId);
  useCompletion(editor, { isOn: view.isCompleting, workspaceId: workspace.id, pageId });

  const press = useEffectEvent((event: KeyboardEvent) => {
    const target = elementAt(event.target);
    if (event.defaultPrevented || target?.closest("[role=dialog]")) {
      return;
    }
    const isWriting = target?.closest("input,textarea,select,[contenteditable=true]");
    if (event.key === "?" && !isWriting) {
      event.preventDefault();
      open("shortcuts");
      return;
    }
    // A second time, the browser searches the whole window.
    const isFinding = target?.closest("search") !== null;
    const bindings: Parameters<typeof keydownHandler>[0] = {
      "Mod-Shift-p": () => {
        open("commands");
        return true;
      },
      ...(editor.view.hasFocus() && {
        "Alt-Shift-ArrowUp": () => {
          COMMANDS.moveUp.run(session);
          return true;
        },
        "Alt-Shift-ArrowDown": () => {
          COMMANDS.moveDown.run(session);
          return true;
        },
      }),
      "Alt-Enter": openLinkAtCaret,
      "Alt-F10": () => {
        toolbar.current?.querySelector<HTMLElement>("button:enabled")?.focus();
        return true;
      },
    };
    for (const { keys, isGlobal, isPossible, run } of allCommands) {
      if (
        keys &&
        isGlobal &&
        (isPossible?.(editor) ?? true) &&
        !(isFinding && keys === COMMANDS.find.keys)
      ) {
        bindings[keys] = () => {
          run(session);
          return true;
        };
      }
    }
    if (keydownHandler(bindings)(editor.view, event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  useEffect(() => {
    // Ahead of the rest of the app, which on a Mac cannot tell ⇧⌘K from its own ⌘K.
    window.addEventListener("keydown", press, true);
    return () => {
      window.removeEventListener("keydown", press, true);
    };
  }, []);

  const { all, chosen } = useEditorState({
    editor,
    selector: ({ editor: now }) => countWords(now),
  });
  const close = () => {
    outer.open(null);
  };
  const shared = { session, onClose: close };
  return (
    <>
      {tools
        ? createPortal(
            <div ref={toolbar} className="grid grid-cols-1 empty:hidden">
              {view.isToolbarOpen ? (
                <Toolbar session={session}>
                  <Hint label="Editor commands" shortcut={keyText("Mod-Shift-p")}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7 shrink-0 p-0 text-muted-foreground"
                      aria-label="Editor commands"
                      onClick={() => {
                        open("commands");
                      }}
                    >
                      <CommandIcon aria-hidden />
                    </Button>
                  </Hint>
                </Toolbar>
              ) : null}
              {panel === "find" ? <FindBar {...shared} /> : null}
            </div>,
            tools,
          )
        : null}
      <div data-writing className="relative min-w-0">
        <EditorContent editor={editor} />
        <SelectionMenu
          session={session}
          before={<AskAiButton session={session} />}
          instead={
            panel === "ai" ? (
              <AskAi session={session} pageId={pageId} menu={SELECTION_MENU} onClose={close} />
            ) : null
          }
        />
        <TableMenu session={session} />
        <BlockHandle editor={editor} />
        <SlashMenu session={session} commands={allCommands} />
        <LinkCard session={session} onOpen={openLink} />
      </div>
      <PageRelations workspaceId={workspace.id} pageId={pageId} />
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
      {panel === "commands" ? <CommandPalette {...shared} /> : null}
      {panel === "link" ? <LinkDialog {...shared} except={pageId} /> : null}
      {panel === "table" ? <TableDialog {...shared} /> : null}
      {panel === "image" ? <ImageDialog {...shared} /> : null}
      {panel === "outline" ? <OutlinePanel {...shared} /> : null}
      {panel === "shortcuts" ? <ShortcutsPanel {...shared} /> : null}
    </>
  );
}

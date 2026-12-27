import type { Editor } from "@tiptap/core";
import { keydownHandler } from "@tiptap/pm/keymap";
import { EditorContent, useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { Command as CommandIcon, Sparkles } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import type { Ref } from "react";
import { createPortal } from "react-dom";
import { PageRelations } from "@/components/page-relations";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { useShell } from "@/hooks/use-shell";
import { useNewPage } from "@/lib/new-page";
import { AskAi, AskAiButton } from "./ask-ai.tsx";
import { SELECTION_MENU, SelectionMenu, TableMenu } from "./bubble.tsx";
import { COMMANDS, allCommands } from "./commands.ts";
import type { Panel, Session } from "./commands.ts";
import { Completion, useCompletion } from "./completion.ts";
import { BlockHandle } from "./drag.tsx";
import { FindBar } from "./find.tsx";
import { keyText } from "./keys.tsx";
import { LinkCard, LinkDialog } from "./links.tsx";
import {
  CommandPalette,
  ImageDialog,
  OutlinePanel,
  ShortcutsPanel,
  TableDialog,
} from "./panels.tsx";
import { pageLink } from "./schema.ts";
import { Search } from "./search.ts";
import { SlashMenu } from "./slash.tsx";
import { useTextEditor } from "./text-editor.tsx";
import type { TextHandle } from "./text-editor.tsx";
import { Toolbar } from "./toolbar.tsx";
import { elementAt, useScrollMemory } from "./view.ts";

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

  const { editor, openLink } = useTextEditor({ ref, start, extensions, onEdit });
  const addPage = () => {
    create(pageId, (id) => {
      editor.chain().focus().insertContent(pageLink(id)).run();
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
      "Alt-Enter": () => {
        const href: unknown =
          editor.getAttributes("link").href ?? editor.getAttributes("image").src;
        if (typeof href !== "string" || !editor.view.hasFocus()) {
          return false;
        }
        openLink(href);
        return true;
      },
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
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-7 shrink-0 p-0 text-muted-foreground"
                    aria-label="Editor commands"
                    title={`Editor commands (${keyText("Mod-Shift-p")})`}
                    onClick={() => {
                      open("commands");
                    }}
                  >
                    <CommandIcon aria-hidden />
                  </Button>
                </Toolbar>
              ) : null}
              {panel === "find" ? <FindBar {...shared} /> : null}
            </div>,
            tools,
          )
        : null}
      <div data-writing className="page-text relative min-w-0">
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
          <Sparkles
            aria-hidden
            className={cn("size-3", view.isCompleting && "text-emerald-600 dark:text-emerald-400")}
          />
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

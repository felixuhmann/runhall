import type { Editor } from "@tiptap/core";
import { Placeholder, Selection } from "@tiptap/extensions";
import { keydownHandler } from "@tiptap/pm/keymap";
import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { Command as CommandIcon, Sparkles } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { PageRelations } from "@/components/page-relations";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { useNewPage } from "@/lib/new-page";
import { isOutside, linkedPageId, pagePath } from "@/lib/pages";
import { useShell } from "@/routes/shell";
import { SelectionMenu, TableMenu } from "./bubble.tsx";
import { COMMANDS, allCommands } from "./commands.ts";
import type { Panel, Session } from "./commands.ts";
import { Completion, useCompletion } from "./completion.ts";
import { BlockHandle } from "./drag.tsx";
import { FindBar } from "./find.tsx";
import { keyText } from "./keys.tsx";
import { LinkCard, LinkDialog } from "./links.tsx";
import { readMarkdown, writeMarkdown } from "./markdown.ts";
import {
  CommandPalette,
  ImageDialog,
  OutlinePanel,
  ShortcutsPanel,
  TableDialog,
} from "./panels.tsx";
import { Paste } from "./paste.ts";
import { PageLinkView } from "./page-link.tsx";
import { PageLink, pageLink, schemaExtensions } from "./schema.ts";
import { Search } from "./search.ts";
import { SlashMenu } from "./slash.tsx";
import { Tables } from "./tables.ts";
import { Toolbar } from "./toolbar.tsx";
import { elementAt, useScrollMemory } from "./view.ts";

const extensions = [
  ...schemaExtensions.map((extension) =>
    extension === PageLink
      ? PageLink.extend({
          // Its clicks go to the handlers of the text, like those on any other link.
          addNodeView: () =>
            ReactNodeViewRenderer(PageLinkView, { as: "span", stopEvent: () => false }),
        })
      : extension,
  ),
  Tables,
  Search,
  Paste,
  Completion,
  Selection.configure({ className: "kept-selection" }),
  Placeholder.configure({
    showOnlyCurrent: false,
    placeholder: ({ editor, node, hasAnchor }) => {
      if (node.type.name === "heading") {
        return `Heading ${node.attrs.level}`;
      }
      if (node.type.name !== "paragraph" || !hasAnchor) {
        return "";
      }
      return editor.isEmpty ? "Press / for commands, or just start writing…" : "Press / for blocks";
    },
  }),
];

function countWords(editor: Editor) {
  const { doc, selection } = editor.state;
  const count = (from: number, to: number) =>
    doc.textBetween(from, to, " ", " ").match(/\S+/gu)?.length ?? 0;
  return { all: count(0, doc.content.size), chosen: count(selection.from, selection.to) };
}

const words = (count: number) => `${count.toLocaleString("en")} ${count === 1 ? "word" : "words"}`;

export interface TextHandle {
  read: () => string;
  /** Where the caret is, or null while someone writes elsewhere. */
  caret: () => number | null;
  focus: (caret: number) => void;
}

/** The text of a page with everything around it that helps to write it. */
export function RichText({
  start,
  session: outer,
  pageId,
  tools,
  panel,
  onEdit,
  onReady,
}: {
  /** The Markdown to begin with, which `readMarkdown` accepts. */
  start: string;
  session: Omit<Session, "editor" | "addPage">;
  panel: Panel | null;
  pageId: string;
  /** Where the toolbar and the search in the text stand. */
  tools: HTMLElement | null;
  onEdit: () => void;
  onReady: (text: TextHandle) => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { create } = useNewPage(workspace.id);
  const wasReading = useRef(false);
  const toolbar = useRef<HTMLDivElement>(null);
  const source = useRef<ReturnType<typeof readMarkdown>>(null);

  const openLink = (href: string) => {
    const target = linkedPageId(href);
    if (target) {
      void navigate(pagePath(workspace.id, target));
    } else if (isOutside(href)) {
      window.open(href, "_blank", "noopener,noreferrer");
    }
  };

  const editor = useEditor({
    extensions,
    // Its nodes must be the ones the editor shows, so that saving recognizes those nobody touched.
    onBeforeCreate: ({ editor: created }) => {
      source.current = readMarkdown(created.schema, start);
      Object.assign(created.options, { content: source.current?.doc });
    },
    editorProps: {
      attributes: {
        "aria-label": "Text",
        "aria-multiline": "true",
        class: "typeset wrap-anywhere",
      },
      handleDOMEvents: {
        // Someone who reads follows a link with a click. Someone who writes puts the caret there.
        mousedown: (view, event) => {
          const anchor = elementAt(event.target)?.closest("a");
          // Its words cannot be edited, so there is nowhere to put the caret.
          const isWhole = anchor?.dataset.page !== undefined;
          wasReading.current =
            Boolean(anchor) && (isWhole || !view.hasFocus() || event.metaKey || event.ctrlKey);
          if (wasReading.current) {
            event.preventDefault();
          }
          return wasReading.current;
        },
        click: (_, event) => {
          const link = elementAt(event.target)?.closest("a");
          if (link) {
            event.preventDefault();
            if (wasReading.current) {
              openLink(link.getAttribute("href") ?? "");
            }
          }
          return Boolean(link);
        },
      },
    },
    onUpdate: onEdit,
  });
  const addPage = () => {
    create(pageId, (id) => {
      // They may have gone on to another page by now.
      if (!editor.isDestroyed) {
        editor.chain().focus().insertContent(pageLink(id)).run();
      }
    });
  };
  const session: Session = { ...outer, editor, addPage };
  const { open, view } = session;
  useScrollMemory(editor, pageId);
  useCompletion(editor, { isOn: view.isCompleting, workspaceId: workspace.id, pageId });

  const ready = useEffectEvent(() => {
    onReady({
      read: () => (source.current ? writeMarkdown(source.current, editor.state.doc) : start),
      caret: () => (editor.view.hasFocus() ? editor.state.selection.head : null),
      focus: (caret) => {
        editor.commands.focus(Math.min(caret, editor.state.doc.content.size));
        // The command waits for the next frame, and someone who types on would lose a letter.
        editor.view.focus();
      },
    });
  });
  useEffect(() => {
    ready();
  }, [editor]);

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
          pageId={pageId}
          isAsking={panel === "ai"}
          onClose={close}
        />
        <TableMenu session={session} />
        <BlockHandle editor={editor} />
        <SlashMenu session={session} />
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

import { EditorContent } from "@tiptap/react";
import { Command as CommandIcon } from "lucide-react";
import { useRef } from "react";
import type { Ref } from "react";
import { createPortal } from "react-dom";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";
import { Completion } from "@/features/editor/model/completion";
import { liveLinkWithSpace } from "@/features/editor/model/schema";
import { Search } from "@/features/editor/model/search";
import { PageRelations } from "@/features/pages/parts/page-relations";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { useShell } from "@/hooks/use-shell";
import { AskAi, AskAiButton } from "./ask-ai.tsx";
import { SELECTION_MENU, SelectionMenu, TableMenu } from "./bubble.tsx";
import { CommandPalette } from "./command-palette.tsx";
import type { Panel, Session } from "./command.ts";
import { allCommands } from "./commands.ts";
import { BlockHandle } from "./drag.tsx";
import { FindBar } from "./find.tsx";
import { ImageDialog } from "./image-dialog.tsx";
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
import { useEditorKeys } from "./use-editor-keys.ts";
import { useScrollMemory } from "./use-scroll-memory.ts";
import { WritingStatus } from "./writing-status.tsx";

const extensions = [Search, Completion];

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

  useEditorKeys({ session, toolbar, openLinkAtCaret });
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
                  <Hint label="Editor commands" shortcut="Mod-Shift-p">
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
      <WritingStatus session={session} />
      {panel === "commands" ? <CommandPalette {...shared} /> : null}
      {panel === "link" ? <LinkDialog {...shared} except={pageId} /> : null}
      {panel === "table" ? <TableDialog {...shared} /> : null}
      {panel === "image" ? <ImageDialog {...shared} /> : null}
      {panel === "outline" ? <OutlinePanel {...shared} /> : null}
      {panel === "shortcuts" ? <ShortcutsPanel {...shared} /> : null}
    </>
  );
}

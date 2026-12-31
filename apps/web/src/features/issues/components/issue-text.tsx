import type { PageTextInput } from "@company/shared";
import { keydownHandler } from "@tiptap/pm/keymap";
import { EditorContent } from "@tiptap/react";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { SelectionMenu, TableMenu } from "@/features/editor/parts/bubble";
import { textCommands } from "@/features/editor/parts/commands";
import type { Panel, TextSession } from "@/features/editor/parts/commands";
import { useTitleAndText } from "@/features/editor/parts/draft";
import type { Caret, DraftHandle } from "@/features/editor/parts/draft";
import { LinkCard, LinkDialog } from "@/features/editor/parts/links";
import { ImageDialog, TableDialog } from "@/features/editor/parts/panels";
import { PlainText } from "@/features/editor/parts/plain-text";
import { SlashMenu } from "@/features/editor/parts/slash";
import { canFormat, useTextEditor } from "@/features/editor/parts/text-editor";
import type { TextHandle } from "@/features/editor/parts/text-editor";
import { TitleBox } from "@/features/editor/parts/title-box";
import "@/editor.css";

export function IssueText({
  ref,
  start,
  caret,
  notice,
  onEdit,
  onSave,
}: {
  ref: Ref<DraftHandle>;
  /** The text to begin with. Later changes to it do nothing. */
  start: PageTextInput;
  caret: Caret | null;
  /** Why the last try was not saved. */
  notice: ReactNode;
  onEdit: () => void;
  onSave: () => void;
}) {
  const [isFormatted] = useState(() => canFormat(start.body));
  const { title, setTitle, titleBox, text } = useTitleAndText(ref, start, caret);
  const shared = { ref: text, start: start.body, onEdit };
  return (
    // It only listens to the keys of the fields in it.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="contents"
      onKeyDownCapture={(event) => {
        if (event.key === "s" && (event.metaKey || event.ctrlKey) && !event.shiftKey) {
          event.preventDefault();
          onSave();
        }
      }}
    >
      <div data-writing>
        <TitleBox
          ref={titleBox}
          value={title}
          placeholder="Title"
          onChange={(next) => {
            setTitle(next);
            onEdit();
          }}
          onDone={() => text.current?.focus(1)}
        />
      </div>
      {notice}
      {isFormatted ? <FormattedText {...shared} /> : <PlainText {...shared} />}
    </div>
  );
}

const NO_EXTENSIONS: Parameters<typeof useTextEditor>[0]["extensions"] = [];

function FormattedText({
  ref,
  start,
  onEdit,
}: {
  ref: Ref<TextHandle>;
  start: string;
  onEdit: () => void;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const { editor, openLink, openLinkAtCaret } = useTextEditor({
    ref,
    start,
    extensions: NO_EXTENSIONS,
    onEdit,
  });
  const session: TextSession = { editor, open: setPanel };
  const dialog = {
    session,
    onClose: () => {
      setPanel(null);
    },
  };
  const keys = keydownHandler({
    "Mod-Shift-k": () => {
      setPanel("link");
      return true;
    },
    "Alt-Enter": openLinkAtCaret,
  });
  return (
    <>
      {/* It only listens to the keys of the text in it. */}
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        data-writing
        className="page-text issue-text relative min-w-0"
        onKeyDownCapture={(event) => {
          if (editor.view.hasFocus() && keys(editor.view, event.nativeEvent)) {
            event.preventDefault();
            // Ahead of the rest of the app, which on a Mac cannot tell ⇧⌘K from its own ⌘K.
            event.stopPropagation();
          }
        }}
      >
        <EditorContent editor={editor} />
        <SelectionMenu session={session} />
        <TableMenu session={session} />
        <SlashMenu session={session} commands={textCommands} />
        <LinkCard session={session} onOpen={openLink} />
      </div>
      {panel === "link" ? <LinkDialog {...dialog} /> : null}
      {panel === "table" ? <TableDialog {...dialog} /> : null}
      {panel === "image" ? <ImageDialog {...dialog} /> : null}
    </>
  );
}

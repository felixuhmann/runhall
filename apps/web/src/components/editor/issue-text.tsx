import { getSchema } from "@tiptap/core";
import type { PageTextInput } from "@company/shared";
import { keydownHandler } from "@tiptap/pm/keymap";
import { EditorContent } from "@tiptap/react";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { SelectionMenu, TableMenu } from "./bubble.tsx";
import { textCommands } from "./commands.ts";
import type { Panel, TextSession } from "./commands.ts";
import { useTitleAndText } from "./draft.tsx";
import type { Caret, DraftHandle } from "./draft.tsx";
import { LinkCard, LinkDialog } from "./links.tsx";
import { readMarkdown } from "./markdown.ts";
import { ImageDialog, TableDialog } from "./panels.tsx";
import { PlainText } from "./plain-text.tsx";
import { schemaExtensions } from "./schema.ts";
import { SlashMenu } from "./slash.tsx";
import { useTextEditor } from "./text-editor.tsx";
import type { TextHandle } from "./text-editor.tsx";
import { TitleBox } from "./title-box.tsx";
import "./editor.css";

const schema = getSchema(schemaExtensions);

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
  const [canFormat] = useState(() => readMarkdown(schema, start.body) !== null);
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
          onChange={(next) => {
            setTitle(next);
            onEdit();
          }}
          onDone={() => text.current?.focus(1)}
        />
      </div>
      {notice}
      {canFormat ? <FormattedText {...shared} /> : <PlainText {...shared} />}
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
  const { editor, openLink } = useTextEditor({ ref, start, extensions: NO_EXTENSIONS, onEdit });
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
    "Alt-Enter": () => {
      const href: unknown = editor.getAttributes("link").href ?? editor.getAttributes("image").src;
      if (typeof href === "string") {
        openLink(href);
      }
      return typeof href === "string";
    },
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

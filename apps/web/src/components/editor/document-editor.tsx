import { getSchema } from "@tiptap/core";
import type { PageTextInput } from "@company/shared";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { FormField } from "@/components/form-field";
import { PageRelations } from "@/components/page-relations";
import { Screen } from "@/components/screen";
import { Textarea } from "@/components/ui/textarea";
import { NEW_PAGE_TITLE } from "@/lib/pages";
import { useShell } from "@/routes/shell";
import type { Controls, Panel } from "./commands.ts";
import { readMarkdown } from "./markdown.ts";
import { RichText } from "./rich-text.tsx";
import type { TextHandle } from "./rich-text.tsx";
import { schemaExtensions } from "./schema.ts";
import { useView } from "./view.ts";
import "./editor.css";

const schema = getSchema(schemaExtensions);

/** Where someone writes: in the title, or at a place in the text. */
export type Caret = "title" | number;

export interface DocumentHandle {
  read: () => PageTextInput;
  caret: () => Caret | null;
}

/** A page someone writes in place: its title, its text and the tools for both. */
export function DocumentEditor({
  ref,
  name,
  start,
  caret,
  trail,
  description,
  actions,
  notice,
  pageId,
  onEdit,
  onSave,
}: {
  ref: Ref<DocumentHandle>;
  /** What the bar and the tab call it. */
  name: string;
  /** The text to begin with. Later changes to it do nothing. */
  start: PageTextInput;
  caret: Caret | null;
  trail: Array<{ label: string; to: string }>;
  description: string;
  actions: (controls: Controls) => ReactNode;
  /** Why the last try was not saved. */
  notice: ReactNode;
  pageId: string;
  onEdit: () => void;
  onSave: () => void;
}) {
  const { workspace } = useShell();
  const { view, change } = useView();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [canFormat] = useState(() => readMarkdown(schema, start.body) !== null);
  const [title, setTitle] = useState(start.title);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const titleBox = useRef<HTMLTextAreaElement>(null);
  const text = useRef<TextHandle>(null);

  useImperativeHandle(ref, () => ({
    read: () => ({
      title: titleBox.current?.value ?? start.title,
      body: text.current?.read() ?? start.body,
    }),
    caret: () =>
      document.activeElement === titleBox.current ? "title" : (text.current?.caret() ?? null),
  }));
  useEffect(() => {
    if (caret === "title") {
      // If the panel of Search goes away in this very moment, it has already queued giving the focus
      // back to its button. This must come after that.
      queueMicrotask(() => {
        titleBox.current?.focus();
        if (start.title === NEW_PAGE_TITLE) {
          titleBox.current?.select();
        }
      });
    } else if (caret !== null) {
      text.current?.focus(caret);
    }
    // Only where someone starts. After that the caret is theirs.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const controls: Controls = { view, changeView: change, open: setPanel };
  return (
    <Screen
      title={name}
      workspace={workspace.name}
      trail={trail}
      actions={actions(controls)}
      tools={<div ref={setTools} />}
    >
      <div className="grid min-w-0 gap-1" data-writing>
        <TitleBox
          ref={titleBox}
          value={title}
          onChange={(next) => {
            setTitle(next);
            onEdit();
          }}
          onDone={() => text.current?.focus(1)}
        />
        <p className="text-sm text-muted-foreground wrap-anywhere">{description}</p>
      </div>
      {notice}
      {canFormat ? (
        <RichText
          start={start.body}
          session={{ ...controls, save: onSave }}
          panel={panel}
          pageId={pageId}
          tools={tools}
          onEdit={onEdit}
          onReady={(handle) => {
            text.current = handle;
          }}
        />
      ) : (
        <>
          <PlainText
            start={start.body}
            onEdit={onEdit}
            onReady={(handle) => {
              text.current = handle;
            }}
          />
          <PageRelations workspaceId={workspace.id} pageId={pageId} />
        </>
      )}
    </Screen>
  );
}

/** Grows with its words. Escape gives back the title that was there before. */
function TitleBox({
  ref,
  value,
  onChange,
  onDone,
}: {
  ref: Ref<HTMLTextAreaElement>;
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
}) {
  const before = useRef(value);
  return (
    <div className="grid text-3xl font-semibold tracking-tight wrap-anywhere">
      <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre-wrap">
        {value || NEW_PAGE_TITLE}{" "}
      </span>
      <textarea
        ref={ref}
        rows={1}
        aria-label="Title"
        placeholder={NEW_PAGE_TITLE}
        value={value}
        className="col-start-1 row-start-1 resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted-foreground/50"
        onFocus={() => {
          before.current = value;
        }}
        onBlur={() => {
          if (!value.trim() && before.current) {
            onChange(before.current);
          }
        }}
        onChange={({ target }) => {
          onChange(target.value.replaceAll(/\s*\n\s*/gu, " "));
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            onDone();
          }
          if (event.key === "Escape" && value !== before.current) {
            onChange(before.current);
          }
        }}
      />
    </div>
  );
}

/** For text that would freeze or crash the editor. */
function PlainText({
  start,
  onEdit,
  onReady,
}: {
  start: string;
  onEdit: () => void;
  onReady: (text: TextHandle) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    onReady({
      read: () => area.current?.value ?? start,
      caret: () =>
        document.activeElement === area.current ? (area.current?.selectionStart ?? null) : null,
      focus: (caret) => {
        area.current?.focus();
        area.current?.setSelectionRange(caret, caret);
      },
    });
    // Its parts read the box when they are called, so once is enough.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <FormField
      label="Text"
      hint="The formatting of this text is too complex to show, so you edit it as Markdown."
    >
      {(control) => (
        <Textarea
          {...control}
          ref={area}
          defaultValue={start}
          onChange={onEdit}
          className="min-h-96"
        />
      )}
    </FormField>
  );
}

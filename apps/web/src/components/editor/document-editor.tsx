import { getSchema } from "@tiptap/core";
import type { PageTextInput } from "@company/shared";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { PageRelations } from "@/components/page-relations";
import { Screen } from "@/components/screen";
import { useShell } from "@/hooks/use-shell";
import type { Controls, Panel } from "./commands.ts";
import { useTitleAndText } from "./draft.tsx";
import type { Caret, DraftHandle } from "./draft.tsx";
import { readMarkdown } from "./markdown.ts";
import { PlainText } from "./plain-text.tsx";
import { RichText } from "./rich-text.tsx";
import { schemaExtensions } from "./schema.ts";
import { TitleBox } from "./title-box.tsx";
import { useView } from "./view.ts";
import "./editor.css";

const schema = getSchema(schemaExtensions);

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
  ref: Ref<DraftHandle>;
  /** What the bar and the tab call it. */
  name: string;
  /** The text to begin with. Later changes to it do nothing. */
  start: PageTextInput;
  caret: Caret | null;
  trail: Array<{ label: string; to: string }>;
  description: ReactNode;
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
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const { title, setTitle, titleBox, text } = useTitleAndText(ref, start, caret);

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
          ref={text}
          start={start.body}
          session={{ ...controls, save: onSave }}
          panel={panel}
          pageId={pageId}
          tools={tools}
          onEdit={onEdit}
        />
      ) : (
        <>
          <PlainText ref={text} start={start.body} onEdit={onEdit} />
          <PageRelations workspaceId={workspace.id} pageId={pageId} />
        </>
      )}
    </Screen>
  );
}

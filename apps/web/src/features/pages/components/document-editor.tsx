import type { PageTextInput } from "@company/shared";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { PageRelations } from "@/features/pages/parts/page-relations";
import { Screen } from "@/components/common/screen";
import { useShell } from "@/hooks/use-shell";
import { NEW_PAGE_TITLE } from "@/features/pages/model/pages";
import type { Controls, Panel } from "@/features/editor/parts/commands";
import { useTitleAndText } from "@/features/editor/parts/draft";
import type { Caret, DraftHandle } from "@/features/editor/parts/draft";
import { PlainText } from "@/features/editor/parts/plain-text";
import { RichText } from "@/features/editor/parts/rich-text";
import { canFormat } from "@/features/editor/parts/text-editor";
import { TitleBox } from "@/features/editor/parts/title-box";
import { useView } from "@/features/editor/parts/view";
import "@/editor.css";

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
  const [isFormatted] = useState(() => canFormat(start.body));
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const { title, setTitle, titleBox, text } = useTitleAndText(
    ref,
    start,
    caret,
    start.title === NEW_PAGE_TITLE,
  );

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
          placeholder={NEW_PAGE_TITLE}
          onChange={(next) => {
            setTitle(next);
            onEdit();
          }}
          onDone={() => text.current?.focus(1)}
        />
        <p className="text-sm text-muted-foreground wrap-anywhere">{description}</p>
      </div>
      {notice}
      {isFormatted ? (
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

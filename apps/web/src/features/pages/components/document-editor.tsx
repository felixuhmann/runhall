import type { PageTextInput } from "@company/shared";
import { useEffect, useState } from "react";
import type { ReactNode, Ref } from "react";
import { createPortal } from "react-dom";
import type { Controls, Panel } from "@/features/editor/parts/command";
import { PlainText } from "@/features/editor/parts/plain-text";
import { RichText } from "@/features/editor/parts/rich-text";
import { canFormat } from "@/features/editor/parts/text-editor";
import { TitleBox } from "@/features/editor/parts/title-box";
import type { Caret, DraftHandle } from "@/features/editor/parts/use-draft";
import { useTitleAndText } from "@/features/editor/parts/use-title-and-text";
import { useView } from "@/features/editor/parts/use-view";
import { NEW_PAGE_TITLE } from "@/features/pages/model/address";
import { PageRelations } from "@/features/pages/parts/page-relations";
import { useShell } from "@/hooks/use-shell";

/** A page someone writes in place: its title, its text and the tools for both. */
export function DocumentEditor({
  ref,
  start,
  caret,
  description,
  actions,
  notice,
  pageId,
  bar,
  tools,
  onEdit,
  onSave,
}: {
  ref: Ref<DraftHandle>;
  /** The text to begin with. Later changes to it do nothing. */
  start: PageTextInput;
  caret: Caret | null;
  description: ReactNode;
  actions: (controls: Controls) => ReactNode;
  /** Why the last try was not saved. */
  notice: ReactNode;
  pageId: string;
  /** Where the screen has room for the actions. */
  bar: HTMLElement | null;
  /** Where it has room for the tools of the text. */
  tools: HTMLElement | null;
  onEdit: () => void;
  onSave: () => void;
}) {
  const { workspace } = useShell();
  const { view, change } = useView();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [isFormatted] = useState(() => canFormat(start.body));
  const { title, setTitle, titleBox, text } = useTitleAndText(
    ref,
    start,
    caret,
    start.title === NEW_PAGE_TITLE,
  );

  // Another text to edit brings its own buttons and takes away the one someone may have been on. The
  // title of the screen, which comes first, takes the focus then, so that it does not get lost.
  useEffect(() => {
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>("h1")?.focus();
    }
  }, []);

  const controls: Controls = { view, changeView: change, open: setPanel };
  return (
    <>
      {bar ? createPortal(actions(controls), bar) : null}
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
        <p className="text-sm wrap-anywhere text-muted-foreground">{description}</p>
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
    </>
  );
}

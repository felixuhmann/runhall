import { pageTextInput } from "@company/shared";
import type { PageTextInput } from "@company/shared";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { LinkButton, PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { LeaveGuard } from "@/components/leave-guard";
import { DocumentEditor } from "./document-editor.tsx";
import type { DocumentHandle } from "./document-editor.tsx";

const empty: PageTextInput = { title: "", body: "" };

/** A page that does not exist until its writer saves it, because they choose first who can read it. */
export default function NewPageEditor({
  trail,
  cancelTo,
  isPending,
  problem,
  onSubmit,
  children,
}: {
  trail: Array<{ label: string; to: string }>;
  cancelTo: string;
  isPending: boolean;
  /** Why the last try was not saved. */
  problem: string | null;
  onSubmit: (text: PageTextInput) => void;
  children: ReactNode;
}) {
  const handle = useRef<DocumentHandle>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [mistake, setMistake] = useState<string | null>(null);
  const submit = () => {
    const text = pageTextInput.safeParse(handle.current?.read());
    setMistake(text.error?.issues[0]?.message ?? null);
    if (text.success && !isPending) {
      onSubmit(text.data);
    }
  };
  const notice = mistake ?? problem;
  return (
    <>
      {isDirty ? <LeaveGuard /> : null}
      <DocumentEditor
        ref={handle}
        name="New page"
        start={empty}
        caret="title"
        trail={trail}
        actions={() => (
          <>
            <LinkButton to={cancelTo} variant="outline" size="sm">
              Cancel
            </LinkButton>
            <PendingButton size="sm" pending={isPending} onClick={submit}>
              Save page
            </PendingButton>
          </>
        )}
        notice={notice ? <ErrorText>{notice}</ErrorText> : null}
        onEdit={() => {
          setIsDirty(true);
        }}
        onSave={submit}
      >
        {children}
      </DocumentEditor>
    </>
  );
}

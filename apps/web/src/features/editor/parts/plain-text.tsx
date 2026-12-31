import { useImperativeHandle, useRef } from "react";
import type { Ref } from "react";
import { FormField } from "@/components/common/form-field";
import { Textarea } from "@/components/ui/textarea";
import type { TextHandle } from "./text-editor.tsx";

/** For text that would freeze or crash the editor. */
export function PlainText({
  ref,
  start,
  onEdit,
}: {
  ref: Ref<TextHandle>;
  start: string;
  onEdit: () => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(
    ref,
    () => ({
      read: () => area.current?.value ?? start,
      caret: () =>
        document.activeElement === area.current ? (area.current?.selectionStart ?? null) : null,
      focus: (caret) => {
        area.current?.focus();
        area.current?.setSelectionRange(caret, caret);
      },
    }),
    [start],
  );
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

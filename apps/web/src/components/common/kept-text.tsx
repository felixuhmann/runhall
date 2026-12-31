import { useState } from "react";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Textarea } from "@/components/ui/textarea";
import { formDraft, unsavedText } from "@/lib/leaving";

/**
 * What someone was writing when they lost the workspace around it. It reads that while the form is
 * still there, and keeps nothing else of the workspace.
 */
export function KeptText() {
  const [text] = useState(unsavedText);
  const [draft] = useState(() => {
    const kept = formDraft();
    kept.set(text !== "", text);
    return kept;
  });
  return text ? (
    <>
      <LeaveGuard draft={draft} />
      <FormField label="Your text" hint="It is not saved. You can still copy it.">
        {(control) => <Textarea {...control} readOnly className="max-h-96 min-h-40" value={text} />}
      </FormField>
    </>
  ) : null;
}

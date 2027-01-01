import { useEffect, useState } from "react";
import { formDraft } from "@/lib/leaving";

/**
 * The draft of a form, for its `LeaveGuard`. `text` is what someone could copy. A dialog also says
 * whether it saves, because it has to stay open then. A form on a screen does not. There it would make
 * a link do nothing until everything is loaded again, also after a refusal.
 */
export function useFormDraft(isUnsaved: boolean, text: string | (() => string), isSaving = false) {
  const [draft] = useState(() => formDraft());
  useEffect(() => {
    draft.set(isUnsaved, text);
  }, [draft, isUnsaved, text]);
  useEffect(() => {
    draft.setSaving(isSaving);
  }, [draft, isSaving]);
  return draft;
}

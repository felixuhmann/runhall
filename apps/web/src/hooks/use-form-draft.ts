import { useEffect, useState } from "react";
import { formDraft } from "@/lib/leaving";

/** The draft of a form in a dialog, for its `LeaveGuard`. `text` is what someone could copy. */
export function useFormDraft(isUnsaved: boolean, text: string) {
  const [draft] = useState(() => formDraft());
  useEffect(() => {
    draft.set(isUnsaved, text);
  }, [draft, isUnsaved, text]);
  return draft;
}

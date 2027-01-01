import type { Agent } from "@company/shared";
import { useEffect } from "react";
import { useFormDraft } from "@/hooks/use-form-draft";

export interface TabProps {
  agent: Agent;
  /** The agent is out of reach, so what is written here can only be copied. */
  isGone: boolean;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
}

/** Tells the guard and the screen around a form whether something in it is not saved. */
export function useTabDraft(isUnsaved: boolean, text: string, onDraft: TabProps["onDraft"]) {
  const draft = useFormDraft(isUnsaved, text);
  useEffect(() => {
    onDraft(isUnsaved);
    return () => {
      onDraft(false);
    };
  }, [isUnsaved, onDraft]);
  return draft;
}

import { useState } from "react";
import { nothingWritten } from "@/features/requests/model/decision";
import type { DecisionDraft } from "@/features/requests/model/decision";

/** What someone wrote on a card stays while they look at something else. Like a message, not after a reload. */
const drafts = new Map<string, DecisionDraft>();

export function useDecisionDraft(cardId: string) {
  const [draft, setDraft] = useState(() => drafts.get(cardId) ?? nothingWritten);
  return {
    draft,
    write: (part: Partial<DecisionDraft>) => {
      const next = { ...draft, ...part };
      drafts.set(cardId, next);
      setDraft(next);
    },
    drop: () => {
      drafts.delete(cardId);
      setDraft(nothingWritten);
    },
  };
}

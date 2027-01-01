import { decideInput } from "@company/shared";
import type { DecideInput, RequestCard } from "@company/shared";
import { useState } from "react";
import { useDecide } from "@/features/requests/api/mutations";
import { useDecisionDraft } from "@/features/requests/parts/use-decision-draft";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/**
 * What someone writes on a card, and sending it. `onDecided` hears only of a decision that counts, once
 * the inbox is up to date, and not when the person has gone on meanwhile.
 */
export function useDecision(card: RequestCard, onDecided?: (decided: RequestCard) => void) {
  const { me, workspace } = useShell();
  const { draft, write, drop } = useDecisionDraft(card.id);
  const decide = useDecide(workspace.id, card, me.user.id, drop);
  /** What the server would refuse, in words that people can act on. */
  const [refused, setRefused] = useState<string>();
  return {
    draft,
    write,
    send: (input: DecideInput) => {
      const reason = decideInput.safeParse(input).error?.issues[0]?.message;
      setRefused(reason);
      if (!reason) {
        decide.send(input, onDecided);
      }
    },
    isSending: decide.isPending,
    problem: refused ?? (decide.error ? explain(decide.error) : undefined),
    isLate: decide.isLate,
    /** Puts away what did not count. */
    dismiss: () => {
      drop();
      decide.reset();
    },
  };
}
export type CardDecision = ReturnType<typeof useDecision>;

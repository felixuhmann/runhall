import type { RequestCard as Card } from "@company/shared";
import { Check, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { useAllowInRoutine, useAskAgain } from "@/features/requests/api/mutations";
import { CardDetails } from "@/features/requests/parts/card-details";
import type { ContentQuery } from "@/features/requests/parts/loaded-content";
import { Outcome } from "@/features/requests/parts/outcome";
import { Unsent } from "@/features/requests/parts/unsent";
import type { CardDecision } from "@/features/requests/parts/use-decision";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** A card that is over: what it was about, how it ended, and what of someone’s own did not count. */
export function DecidedCard({
  card,
  waitsFor,
  content,
  decision,
  isExpanded,
  setIsExpanded,
}: {
  card: Card;
  waitsFor: string | null;
  content: ContentQuery;
  decision: CardDecision;
  isExpanded: boolean;
  setIsExpanded: (isExpanded: boolean) => void;
}) {
  const { workspace } = useShell();
  const askAgain = useAskAgain(workspace.id, card);
  const allowNext = useAllowInRoutine(workspace.id, card);
  let next: ReactNode = null;
  if (card.isStillAllowed) {
    next = (
      <PendingButton
        icon={RotateCcw}
        variant="outline"
        size="sm"
        pending={askAgain.isPending}
        onClick={() => {
          askAgain.mutate();
        }}
      >
        Ask again
      </PendingButton>
    );
  } else if (card.state === "expired" && card.routine && !card.asksEachTime) {
    next = (
      <PendingButton
        icon={Check}
        variant="outline"
        size="sm"
        pending={allowNext.isPending}
        onClick={() => {
          allowNext.mutate();
        }}
      >
        Allow in this routine
      </PendingButton>
    );
  }
  return (
    <>
      <CardDetails
        card={card}
        content={content}
        isExpanded={isExpanded}
        setIsExpanded={setIsExpanded}
      />
      <Outcome card={card} waitsFor={waitsFor}>
        {next}
      </Outcome>
      {askAgain.error ? <ErrorText>{explain(askAgain.error)}</ErrorText> : null}
      {allowNext.error ? <ErrorText>{explain(allowNext.error)}</ErrorText> : null}
      <Unsent card={card} decision={decision} />
    </>
  );
}

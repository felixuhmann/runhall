import type { RequestCard as Card } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AgentFace } from "@/features/people/parts/names";
import { requestContentQuery } from "@/features/requests/api/queries";
import { placeOf } from "@/features/requests/model/requests";
import { describeAsking, labelOf } from "@/features/requests/model/wording";
import { DecidedCard } from "@/features/requests/parts/decided-card";
import { OpenCard } from "@/features/requests/parts/open-card";
import { useDecision } from "@/features/requests/parts/use-decision";
import { useFocusAfter } from "@/features/requests/parts/use-focus-after";
import { useShell } from "@/hooks/use-shell";

/**
 * `threadId` is where the person sees the card, and so what “in this thread” means. `waitsFor` is the
 * device without which the thread of the card cannot go on now. `onDecided`
 * hears only of a decision that counts, once the inbox is up to date, and not when the person has
 * gone on meanwhile.
 */
export function RequestCard({
  card,
  threadId,
  waitsFor,
  onDecided,
}: {
  card: Card;
  threadId: string;
  waitsFor: string | null;
  onDecided?: (decided: Card) => void;
}) {
  const { workspace } = useShell();
  const isOpen = card.state === "open";
  const box = useFocusAfter(!isOpen);
  const decision = useDecision(card, onDecided);
  // Whoever decides can still read what it was about.
  const [isExpanded, setIsExpanded] = useState(isOpen);
  const isQuestion = card.kind === "question";
  const content = useQuery({
    ...requestContentQuery(workspace.id, card.id),
    enabled: card.kind !== "takeover" && (isOpen || isExpanded || isQuestion),
  });
  return (
    <section
      {...box}
      id={placeOf(threadId, card.id)}
      role="group"
      aria-label={labelOf(card)}
      className="grid scroll-my-6 gap-3 rounded-xl border p-4 text-sm leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <header className="flex items-start gap-3">
        <AgentFace face={card.agent.face} />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="text-xs text-muted-foreground">{describeAsking(card)}</p>
          {/* The questions say it themselves. */}
          {isQuestion && content.data ? null : <p className="font-medium">{card.title}</p>}
        </div>
      </header>
      {isOpen ? (
        <OpenCard card={card} threadId={threadId} content={content} decision={decision} />
      ) : (
        <DecidedCard
          card={card}
          waitsFor={waitsFor}
          content={content}
          decision={decision}
          isExpanded={isExpanded}
          setIsExpanded={setIsExpanded}
        />
      )}
    </section>
  );
}

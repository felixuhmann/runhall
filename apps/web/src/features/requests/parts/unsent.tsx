import type { RequestCard as Card } from "@company/shared";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { wordsOf } from "@/features/requests/model/decision";
import { describeUnsent } from "@/features/requests/model/wording";
import type { CardDecision } from "@/features/requests/parts/use-decision";
import { useShell } from "@/hooks/use-shell";

/**
 * What this person wrote and never sent stays until they put it away, and they learn when their own
 * decision did not count.
 */
export function Unsent({
  card: { kind, by },
  decision: { draft, isSending, isLate, dismiss },
}: {
  card: Card;
  decision: CardDecision;
}) {
  const { me } = useShell();
  const words = wordsOf(draft);
  if (isSending || by?.id === me.user.id || (!isLate && !words)) {
    return null;
  }
  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded-lg bg-muted px-3 py-2">
      <p>{describeUnsent({ kind, by: by?.name, isLate, hasWords: words !== "" })}</p>
      {words ? (
        <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">{words}</p>
      ) : null}
      <Button variant="outline" size="sm" onClick={dismiss}>
        <Check aria-hidden data-icon="inline-start" />
        Got it
      </Button>
    </div>
  );
}

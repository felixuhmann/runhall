import type { Conversation } from "@company/shared";
import { CircleHelp, MessageSquareText } from "lucide-react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { placeOf, showCard } from "@/features/requests/model/requests";

/** Stands above the composer, because a card can be far up by now, and on a computer that hides the thread. */
export function WaitingRequests({
  threadId,
  requests,
  uncover,
}: {
  threadId: string;
  requests: Conversation["requests"];
  /** Takes away what hides the thread. */
  uncover?: () => void;
}) {
  const open = requests.filter(({ state }) => state === "open");
  const [first] = open;
  if (!first) {
    return null;
  }
  return (
    <div className="flex items-center gap-3 rounded-xl border px-3 py-1.5 text-sm">
      <CircleHelp aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1">
        {open.length === 1 ? "1 request is waiting" : `${open.length} requests are waiting`}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (uncover) {
            // A card that is still hidden cannot take the focus.
            flushSync(uncover);
          }
          showCard(placeOf(threadId, first.id));
        }}
      >
        <MessageSquareText aria-hidden data-icon="inline-start" />
        Show
      </Button>
    </div>
  );
}

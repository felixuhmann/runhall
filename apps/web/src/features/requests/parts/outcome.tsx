import type { RequestCard as Card } from "@company/shared";
import { Ban, Check, CircleSlash, Hourglass } from "lucide-react";
import type { LucideProps } from "lucide-react";
import type { ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { outcomeOf, progressOf } from "@/features/requests/model/outcome";
import { Whole } from "@/features/requests/parts/whole";
import { formatInstant } from "@/lib/format/time";

function StateIcon({ card: { state, isDone }, ...props }: { card: Card } & LucideProps) {
  if (state === "expired") {
    return <Hourglass {...props} />;
  }
  if (state === "closed" || isDone === false) {
    return <CircleSlash {...props} />;
  }
  return state === "declined" ? <Ban {...props} /> : <Check {...props} />;
}

/** How a card ended and what came of it. `children` is what someone can do about the next time. */
export function Outcome({
  card,
  waitsFor,
  children,
}: {
  card: Card;
  waitsFor: string | null;
  children: ReactNode;
}) {
  const progress = progressOf(card, waitsFor);
  const { state, at, reason, isDone, routine, isStillAllowed } = card;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
      <div role="status" className="flex min-w-0 grow basis-64 items-start gap-2 wrap-anywhere">
        <StateIcon
          card={card}
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0">
          <p>
            {outcomeOf(card)}
            {at ? <span className="text-muted-foreground"> · {formatInstant(at)}</span> : null}
          </p>
          {reason ? <p className="whitespace-pre-wrap text-muted-foreground">{reason}</p> : null}
          {state === "expired" ? (
            <p className="text-muted-foreground">
              Nobody answered before the next run, or the routine ended. Nothing was done.
              {isStillAllowed && routine
                ? ` “${routine.name}” no longer asks for this from its next run on.`
                : null}
            </p>
          ) : null}
          {isDone ? <p className="text-muted-foreground">Done.</p> : null}
          <Result card={card} />
          {progress ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              {progress.isBusy ? <Spinner aria-hidden /> : null}
              {progress.text}
            </p>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}

/** What came back to the agent, as far as people have to know it. */
function Result({ card: { agent, connected, mac, isDone, result } }: { card: Card }) {
  if (connected && result !== null) {
    return connected === "failed" || connected === "success" ? (
      <Whole label="Server reply" text={result} />
    ) : (
      <p className="text-muted-foreground">{result}</p>
    );
  }
  if (isDone !== false) {
    return null;
  }
  if (mac) {
    return (
      <>
        {mac === "failed" ? <p className="font-medium">It did not work.</p> : null}
        <Whole label="Result" text={result ?? ""} />
      </>
    );
  }
  return (
    <>
      <p className="font-medium">Nothing was changed.</p>
      <p className="whitespace-pre-wrap text-muted-foreground">
        {agent.name} got back: {result}
      </p>
    </>
  );
}

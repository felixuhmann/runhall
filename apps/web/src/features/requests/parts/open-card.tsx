import type { Allowance, RequestCard as Card } from "@company/shared";
import { ErrorText } from "@/components/common/feedback";
import { ComputerPanel } from "@/features/computers/parts/computer-panel";
import { Decision } from "@/features/requests/parts/decision";
import { LoadedContent } from "@/features/requests/parts/loaded-content";
import type { ContentQuery } from "@/features/requests/parts/loaded-content";
import { Questions } from "@/features/requests/parts/questions";
import type { CardDecision } from "@/features/requests/parts/use-decision";

/** A card that waits for someone: to take over, to answer, or to allow a call. */
export function OpenCard({
  card,
  threadId,
  content,
  decision: { draft, write, send, isSending, problem },
}: {
  card: Card;
  threadId: string;
  content: ContentQuery;
  decision: CardDecision;
}) {
  if (card.kind === "takeover") {
    return <Takeover card={card} />;
  }
  const allow = (allowance: Allowance) => {
    send(
      allowance === "thread"
        ? { decision: "allow", allowance, conversationId: threadId }
        : { decision: "allow", allowance },
    );
  };
  return (
    <>
      {content.data?.kind === "questions" ? (
        <Questions
          questions={content.data.questions}
          draft={draft.answers}
          setDraft={(answers) => {
            write({ answers });
          }}
          isSending={isSending}
          send={(answers) => {
            send({ decision: "answer", answers });
          }}
        />
      ) : (
        <div>
          <LoadedContent query={content} />
        </div>
      )}
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      {card.kind === "approval" ? (
        <Decision
          card={card}
          isReady={content.data !== undefined}
          isSending={isSending}
          reason={draft.reason}
          setReason={(reason) => {
            write({ reason });
          }}
          allow={allow}
          decline={() => {
            send({ decision: "decline", reason: draft.reason?.trim() || null });
          }}
        />
      ) : null}
    </>
  );
}

function Takeover({ card: { agent, conversationId, threads, title } }: { card: Card }) {
  return threads.some((row) => row.conversationId === conversationId) ? (
    <ComputerPanel agent={agent} conversationId={conversationId} reason={title} />
  ) : (
    <p className="text-muted-foreground">Someone who can open the task needs to take over.</p>
  );
}

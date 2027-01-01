import { decideInput } from "@company/shared";
import type { DecideInput, RequestCard as Card } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Check, RotateCcw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { ComputerPanel } from "@/features/computers/parts/computer-panel";
import { AgentFace } from "@/features/people/parts/names";
import { useDecide, useAskAgain, useAllowInRoutine } from "@/features/requests/api/mutations";
import { requestContentQuery } from "@/features/requests/api/queries";
import { noAnswers } from "@/features/requests/model/answers";
import type { AnswerDraft } from "@/features/requests/model/answers";
import { isCounted, placeOf } from "@/features/requests/model/requests";
import { Shown } from "@/features/requests/parts/card-details";
import { Decision } from "@/features/requests/parts/decision";
import { Outcome } from "@/features/requests/parts/outcome";
import { Questions } from "@/features/requests/parts/questions";
import { CallContent } from "@/features/requests/parts/request-content";
import { Unsent } from "@/features/requests/parts/unsent";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

interface Draft {
  answers: AnswerDraft;
  /** Why not. Null until someone chooses Don’t allow. */
  reason: string | null;
}
const nothingWritten: Draft = { answers: noAnswers, reason: null };
/** What someone wrote on a card stays while they look at something else. Like a message, not after a reload. */
const drafts = new Map<string, Draft>();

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
  const { me, workspace } = useShell();
  const box = useRef<HTMLElement>(null);
  const hadFocus = useRef(false);
  const [draft, setShownDraft] = useState(() => drafts.get(card.id) ?? nothingWritten);
  const setDraft = (next: Draft) => {
    drafts.set(card.id, next);
    setShownDraft(next);
  };
  const isOpen = card.state === "open";
  // The buttons go away with whoever decides, and focus with them.
  useLayoutEffect(() => {
    if (!isOpen && hadFocus.current && document.activeElement === document.body) {
      box.current?.focus({ preventScroll: true });
    }
  }, [isOpen]);
  const [isExpanded, setIsExpanded] = useState(isOpen);
  const content = useQuery({
    ...requestContentQuery(workspace.id, card.id),
    enabled: card.kind !== "takeover" && (isOpen || isExpanded || card.kind === "question"),
  });
  const decide = useDecide(workspace.id, card, (decided, sent) => {
    if (isCounted(decided, me.user.id, sent)) {
      drafts.delete(card.id);
      setShownDraft(nothingWritten);
    }
  });
  /** What the server would refuse, in words that people can act on. */
  const [problem, setProblem] = useState<string>();
  const send = (input: DecideInput) => {
    const refused = decideInput.safeParse(input).error?.issues[0]?.message;
    setProblem(refused);
    if (!refused) {
      decide.mutate(input, {
        onSuccess: (decided) => {
          if (isCounted(decided, me.user.id, input)) {
            onDecided?.(decided);
          }
        },
      });
    }
  };
  const askAgain = useAskAgain(workspace.id, card);
  const allowNext = useAllowInRoutine(workspace.id, card);
  const isLate = decide.data !== undefined && !isCounted(decide.data, me.user.id, decide.variables);
  const { agent, kind, title, asked } = card;
  const isQuestion = kind === "question";
  const takeover = kind === "takeover";
  return (
    <section
      ref={box}
      id={placeOf(threadId, card.id)}
      role="group"
      aria-label={isQuestion ? `${agent.name} asks: ${title}` : `${agent.name}: ${title}`}
      tabIndex={-1}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onBlur={({ relatedTarget }) => {
        hadFocus.current &&= relatedTarget === null;
      }}
      className="grid scroll-my-6 gap-3 rounded-xl border p-4 text-sm leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <header className="flex items-start gap-3">
        <AgentFace face={agent.face} />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="text-xs text-muted-foreground">
            {takeover
              ? agent.name + " asked you to take over"
              : isQuestion
                ? `${agent.name} asks${asked ? ` ${asked}` : ""}`
                : isOpen
                  ? `${agent.name} needs your permission`
                  : `${agent.name} asked for permission`}
          </p>
          {isQuestion && content.data ? null : <p className="font-medium">{title}</p>}
        </div>
      </header>
      {takeover ? (
        isOpen ? (
          card.threads.some((row) => row.conversationId === card.conversationId) ? (
            <ComputerPanel agent={agent} conversationId={card.conversationId} reason={title} />
          ) : (
            <p className="text-muted-foreground">
              Someone who can open the task needs to take over.
            </p>
          )
        ) : null
      ) : content.data?.kind === "questions" ? (
        isOpen ? (
          <Questions
            questions={content.data.questions}
            draft={draft.answers}
            setDraft={(answers) => {
              setDraft({ ...draft, answers });
            }}
            isSending={decide.isPending}
            send={(answers) => {
              send({ decision: "answer", answers });
            }}
          />
        ) : (
          <dl className="grid gap-2">
            {content.data.questions.map(({ question }, index) => (
              <div key={index} className="wrap-anywhere whitespace-pre-wrap">
                <dt className="text-muted-foreground">{question}</dt>
                <dd className="font-medium empty:hidden">{card.answers?.[index]}</dd>
              </div>
            ))}
          </dl>
        )
      ) : (
        <Shown isOpen={isOpen} isExpanded={isExpanded} setIsExpanded={setIsExpanded}>
          {content.data ? (
            <CallContent content={content.data} workspace={workspace} />
          ) : content.error ? (
            <div className="grid justify-items-start gap-2">
              <ErrorText>{explain(content.error)}</ErrorText>
              <PendingButton
                icon={RotateCcw}
                variant="outline"
                size="sm"
                pending={content.isFetching}
                onClick={() => void content.refetch()}
              >
                Try again
              </PendingButton>
            </div>
          ) : (
            <Skeleton role="status" aria-label="Loading" className="h-16" />
          )}
        </Shown>
      )}
      {isOpen && (problem || decide.error) ? (
        <ErrorText>{problem ?? explain(decide.error)}</ErrorText>
      ) : null}
      {isOpen ? (
        isQuestion || takeover ? null : (
          <Decision
            card={card}
            isReady={content.data !== undefined}
            isSending={decide.isPending}
            reason={draft.reason}
            setReason={(reason) => {
              setDraft({ ...draft, reason });
            }}
            allow={(allowance) => {
              send(
                allowance === "thread"
                  ? { decision: "allow", allowance, conversationId: threadId }
                  : { decision: "allow", allowance },
              );
            }}
            decline={() => {
              send({ decision: "decline", reason: draft.reason?.trim() || null });
            }}
          />
        )
      ) : (
        <Outcome card={card} waitsFor={waitsFor}>
          {card.isStillAllowed ? (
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
          ) : card.state === "expired" && card.routine && !card.asksEachTime ? (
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
          ) : null}
        </Outcome>
      )}
      {askAgain.error ? <ErrorText>{explain(askAgain.error)}</ErrorText> : null}
      {allowNext.error ? <ErrorText>{explain(allowNext.error)}</ErrorText> : null}
      {isOpen || decide.isPending ? null : (
        <Unsent
          isQuestion={isQuestion}
          isLate={isLate}
          by={card.by?.id === me.user.id ? null : card.by?.name}
          text={[...draft.answers.answers.map((it) => it.text), draft.reason ?? ""]
            .filter((it) => it.trim())
            .join("\n")}
          onDismiss={() => {
            drafts.delete(card.id);
            setShownDraft(nothingWritten);
            decide.reset();
          }}
        />
      )}
    </section>
  );
}

import { decideInput, endpoints } from "@company/shared";
import type { Allowance, DecideInput, RequestCard as Card } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  Hourglass,
  RotateCcw,
  X,
} from "lucide-react";
import { use, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { conversationQuery } from "@/features/chat/api/queries";
import type { Work } from "@/features/chat/model/conversations";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { ComputerPanel } from "@/features/computers/parts/computer-panel";
import { inboxQuery } from "@/features/inbox/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { inboxRequestQuery, requestContentQuery } from "@/features/requests/api/queries";
import {
  deviceAwaited,
  isCounted,
  outcomeOf,
  placeOf,
  progressOf,
  stepIn,
} from "@/features/requests/model/requests";
import { noAnswers, Questions } from "@/features/requests/parts/questions";
import type { AnswerDraft } from "@/features/requests/parts/questions";
import { CallContent, Whole } from "@/features/requests/parts/request-content";
import { threadsKey } from "@/features/threads/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { formatInstant } from "@/lib/format/time";

/** The cards that these steps, or the tasks they handed over, put in front of people. */
export function Requests({ work }: { work: Array<Work> }) {
  const thread = use(TaskContext)?.conversation;
  if (!thread) {
    return null;
  }
  const steps = new Set(work.flatMap((it) => ("position" in it ? [it.position] : [])));
  return thread.requests
    .filter((card) => steps.has(stepIn(card, thread.id) ?? 0))
    .map((card) => (
      <RequestCard
        key={card.id}
        card={card}
        threadId={thread.id}
        // A task has a run of its own.
        waitsFor={
          card.conversationId === thread.id
            ? deviceAwaited(thread.run.waitsForDevice, thread.device)
            : null
        }
      />
    ));
}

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
  const client = useQueryClient();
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
  const show = (decided: Card) => {
    for (const { conversationId } of card.threads) {
      const { queryKey } = conversationQuery(workspace.id, conversationId);
      client.setQueryData(
        queryKey,
        (saved) =>
          saved && {
            ...saved,
            requests: saved.requests.map((it) => (it.id === decided.id ? decided : it)),
          },
      );
      // The run that goes on with it is news too.
      void client.invalidateQueries({ queryKey });
    }
    client.setQueryData(
      inboxRequestQuery(workspace.id, decided.id).queryKey,
      (saved) => saved && { ...saved, card: decided },
    );
    client.setQueryData(
      inboxQuery(workspace.id).queryKey,
      (saved) =>
        saved && { ...saved, waiting: saved.waiting.filter((it) => it.card.id !== decided.id) },
    );
    return client.invalidateQueries({ queryKey: threadsKey(workspace.id) });
  };
  const target = { workspaceId: workspace.id, requestId: card.id };
  const decide = useMutation({
    mutationFn: (input: DecideInput) => call(endpoints.decide, target, input),
    onSuccess: (decided, sent) => {
      if (isCounted(decided, me.user.id, sent)) {
        drafts.delete(card.id);
        setShownDraft(nothingWritten);
      }
      return show(decided);
    },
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
  const askAgain = useMutation({
    mutationFn: () => call(endpoints.askAgain, target, null),
    onSuccess: show,
  });
  const allowNext = useMutation({
    mutationFn: () => call(endpoints.allowInRoutine, target, null),
    onSuccess: show,
  });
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

/** A decided card keeps what it was about, behind a line that opens. */
function Shown({
  isOpen,
  isExpanded,
  setIsExpanded,
  children,
}: {
  isOpen: boolean;
  isExpanded: boolean;
  setIsExpanded: (isExpanded: boolean) => void;
  children: ReactNode;
}) {
  if (isOpen) {
    return <div>{children}</div>;
  }
  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
      <CollapsibleTrigger className="group/line flex items-center gap-2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        Details
        <ChevronRight
          aria-hidden
          className="size-3.5 transition-transform group-data-panel-open/line:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function Decision({
  card: { agent, tool, canAllowAlways, asksEachTime, isPublic, routine },
  isReady,
  isSending,
  reason,
  setReason,
  allow,
  decline,
}: {
  card: Card;
  /** Nobody decides about something they cannot see yet. */
  isReady: boolean;
  isSending: boolean;
  reason: string | null;
  setReason: (reason: string | null) => void;
  allow: (allowance: Allowance) => void;
  decline: () => void;
}) {
  if (reason !== null) {
    return (
      <div className="grid gap-2">
        <Textarea
          aria-label="Reason"
          placeholder={`Tell ${agent.name} why, or what to do instead. You can leave this empty.`}
          rows={2}
          className="max-h-60"
          autoFocus
          value={reason}
          readOnly={isSending}
          onChange={({ target }) => {
            setReason(target.value);
          }}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={isSending}
            onClick={() => {
              setReason(null);
            }}
          >
            <X aria-hidden data-icon="inline-start" />
            Cancel
          </Button>
          <PendingButton icon={Ban} size="sm" pending={isSending} onClick={decline}>
            Don’t allow
          </PendingButton>
        </div>
      </div>
    );
  }
  const isOff = !isReady || isSending;
  /** What someone allows beyond this call has no limits of its own, so it says so. */
  const free = `“${tool}” needs no permission for anything ${agent.name} has access to`;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={isOff}
        onClick={() => {
          setReason("");
        }}
      >
        <Ban aria-hidden data-icon="inline-start" />
        Don’t allow
      </Button>
      {asksEachTime ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={isOff} />}>
            More
            <ChevronDown aria-hidden data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <Choice
              title="Allow in this thread"
              about={`${free}, here and in the tasks of this thread.`}
              onClick={() => {
                allow("thread");
              }}
            />
            {routine ? (
              <Choice
                title="Allow in this routine"
                about={`${free}, in each run of “${routine.name}” and its tasks, also when its instruction changes.`}
                onClick={() => {
                  allow("routine");
                }}
              />
            ) : null}
            {canAllowAlways ? (
              <Choice
                title="Always allow"
                about={
                  isPublic
                    ? `${free}, for everyone who uses it.`
                    : `${free}, when it works for you.`
                }
                onClick={() => {
                  allow("always");
                }}
              />
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <PendingButton
        icon={Check}
        size="sm"
        pending={isSending}
        disabled={!isReady}
        onClick={() => {
          allow("once");
        }}
      >
        Allow once
      </PendingButton>
    </div>
  );
}

function Choice({ title, about, onClick }: { title: string; about: string; onClick: () => void }) {
  return (
    <DropdownMenuItem className="items-start" onClick={onClick}>
      <Check aria-hidden className="mt-0.5" />
      <span className="grid gap-0.5">
        {title}
        <span className="text-xs text-muted-foreground">{about}</span>
      </span>
    </DropdownMenuItem>
  );
}

function Outcome({
  card,
  waitsFor,
  children,
}: {
  card: Card;
  waitsFor: string | null;
  children: ReactNode;
}) {
  const progress = progressOf(card, waitsFor);
  const { state, at, reason, result, isDone, routine, isStillAllowed } = card;
  const Icon =
    state === "expired"
      ? Hourglass
      : state === "closed" || isDone === false
        ? CircleSlash
        : state === "declined"
          ? Ban
          : Check;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
      <div role="status" className="flex min-w-0 grow basis-64 items-start gap-2 wrap-anywhere">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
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
          {card.connected && result !== null ? (
            card.connected === "failed" || card.connected === "success" ? (
              <Whole label="Server reply" text={result} />
            ) : (
              <p className="text-muted-foreground">{result}</p>
            )
          ) : card.mac && isDone === false ? (
            <>
              {card.mac === "failed" ? <p className="font-medium">It did not work.</p> : null}
              <Whole label="Result" text={result ?? ""} />
            </>
          ) : isDone === false ? (
            <>
              <p className="font-medium">Nothing was changed.</p>
              <p className="whitespace-pre-wrap text-muted-foreground">
                {card.agent.name} got back: {result}
              </p>
            </>
          ) : null}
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

/**
 * What this person wrote and never sent stays until they put it away, and they learn when their own
 * decision did not count. `by` is who decided, null for themselves and undefined for nobody.
 */
function Unsent({
  isQuestion,
  isLate,
  by,
  text,
  onDismiss,
}: {
  isQuestion: boolean;
  isLate: boolean;
  by: string | null | undefined;
  text: string;
  onDismiss: () => void;
}) {
  if (by === null || (!isLate && !text)) {
    return null;
  }
  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded-lg bg-muted px-3 py-2">
      <p>
        {!by
          ? `This was closed before you decided.${text ? " This was not sent:" : ""}`
          : isLate
            ? `${by} was faster, so your decision did not count.`
            : `${by} ${isQuestion ? "answered" : "decided"} first. This was not sent:`}
      </p>
      {text ? (
        <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">{text}</p>
      ) : null}
      <Button variant="outline" size="sm" onClick={onDismiss}>
        <Check aria-hidden data-icon="inline-start" />
        Got it
      </Button>
    </div>
  );
}

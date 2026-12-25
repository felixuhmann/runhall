import { zodResolver } from "@hookform/resolvers/zod";
import { askInput, endpoints, isUnderWay, messageText } from "@company/shared";
import type { AskInput, Conversation, ConversationList, Lookup } from "@company/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CirclePause, FileText, History, Search, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/buttons";
import { Composer } from "@/components/composer";
import { Disclosure } from "@/components/disclosure";
import { ErrorText } from "@/components/feedback";
import { Markdown } from "@/components/markdown";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageContent } from "@/components/ui/message";
import { Spinner } from "@/components/ui/spinner";
import { call, codeOf } from "@/lib/api";
import { activityOf, askPath, conversationPath, mergeResponse, pauseOf, turnsOf } from "@/lib/ask";
import type { Entry, Turn } from "@/lib/ask";
import { describeUsed, explain, formatAgo, formatInstant, pauseText } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { conversationQuery, conversationsQuery, stepResultsQuery } from "@/lib/queries";
import { useConversation, useSay } from "@/lib/use-conversation";
import { LoadedScreen, useShell } from "@/routes/shell";

export function Ask() {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  // The same for every try, so that sending again asks once.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  const form = useForm({ resolver: zodResolver(askInput), defaultValues: { question: "" } });
  const ask = useMutation({
    mutationFn: (input: AskInput) =>
      call(endpoints.ask, { workspaceId: workspace.id, conversationId }, input),
    onSuccess: async (conversation) => {
      client.setQueryData(conversationQuery(workspace.id, conversationId).queryKey, conversation);
      await navigate(conversationPath(workspace.id, conversationId));
    },
    onError: (error) => {
      if (codeOf(error) === "already_created") {
        setConversationId(crypto.randomUUID());
      }
    },
  });
  useEffect(() => {
    form.setFocus("question");
  }, [form]);
  return (
    <Screen title="Ask" workspace={workspace.name}>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 md:pt-8">
        <Empty className="flex-none">
          <EmptyHeader>
            <EmptyTitle>What do you want to know?</EmptyTitle>
            <EmptyDescription>
              Answers come from the pages you can read. Only you see what you ask.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((input) => {
              ask.mutate(input);
            })(event)
          }
        >
          <Composer
            field={form.register("question")}
            label="Question"
            placeholder="Ask about anything in your pages"
            rows={3}
            error={form.formState.errors.question?.message}
            action="Ask"
            isPending={ask.isPending}
          />
          {ask.error ? <AskFailed error={ask.error} /> : null}
        </form>
        <Earlier />
      </div>
    </Screen>
  );
}

/** What this person asked before. */
function Earlier() {
  const { workspace } = useShell();
  const { data, error, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery(
    conversationsQuery(workspace.id),
  );
  const conversations = data?.pages.flatMap((page) => page.conversations) ?? [];
  return (
    <>
      {conversations.length > 0 ? (
        <section aria-labelledby="earlier" className="mt-4 flex flex-col gap-2">
          <h2 id="earlier" className="px-3 text-sm font-medium text-muted-foreground">
            Your conversations
          </h2>
          <ul>
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <ConversationRow conversation={conversation} />
              </li>
            ))}
          </ul>
          {hasNextPage ? (
            <div>
              <PendingButton
                variant="ghost"
                size="sm"
                pending={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
              >
                Show more
              </PendingButton>
            </div>
          ) : null}
        </section>
      ) : null}
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
    </>
  );
}

function ConversationRow({
  conversation: { id, question, status, at },
}: {
  conversation: ConversationList["conversations"][number];
}) {
  const { workspace } = useShell();
  const mark = isUnderWay(status) ? "Working" : status === "paused" ? "Paused" : null;
  return (
    <Item size="sm" render={<Link to={conversationPath(workspace.id, id)} />}>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <span className="truncate">{question}</span>
        </ItemTitle>
      </ItemContent>
      <ItemActions>
        {mark ? <Badge variant="secondary">{mark}</Badge> : null}
        <time dateTime={at} title={formatInstant(at)} className="text-muted-foreground">
          {formatAgo(at)}
        </time>
      </ItemActions>
    </Item>
  );
}

function AskFailed({ error }: { error: Error }) {
  const { workspace } = useShell();
  const code = codeOf(error);
  if (code === "no_model") {
    return (
      <ErrorText>
        {workspace.role === "owner" ? (
          <>
            Ask has no model yet.{" "}
            <Link to={`/w/${workspace.id}/settings/models`}>Choose one in Models</Link>
          </>
        ) : (
          `Ask has no model yet. ${workspace.owner.name} owns this workspace and can choose one.`
        )}
      </ErrorText>
    );
  }
  return (
    <ErrorText>
      {code === "already_created"
        ? "An earlier try already sent something else. Sending now adds this too."
        : explain(error)}
    </ErrorText>
  );
}

export function ConversationScreen() {
  const { workspace } = useShell();
  const { conversationId = "" } = useParams();
  return (
    <LoadedScreen query={useConversation(workspace.id, conversationId)} workspace={workspace}>
      {(conversation) => <Thread key={conversation.id} conversation={conversation} />}
    </LoadedScreen>
  );
}

function Thread({ conversation }: { conversation: Conversation }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { id: conversationId, run } = conversation;
  const turns = turnsOf(conversation);
  const isFollowUp = turns.length > 1;
  const newest = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isFollowUp) {
      newest.current?.scrollIntoView();
    }
  }, [isFollowUp, run.id]);
  const stop = useMutation({
    mutationFn: () =>
      call(endpoints.stopRun, { workspaceId: workspace.id, conversationId }, { runId: run.id }),
    onSuccess: (stopped) => {
      const { queryKey } = conversationQuery(workspace.id, conversationId);
      client.setQueryData(queryKey, (saved) => mergeResponse(saved, stopped));
    },
  });
  return (
    <Screen
      title="Ask"
      workspace={workspace.name}
      actions={
        <LinkButton to={askPath(workspace.id)} variant="outline" size="sm">
          New question
        </LinkButton>
      }
    >
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6">
        {turns.slice(0, -1).map((turn) => (
          <TurnView key={turn.run.id} turn={turn} />
        ))}
        {/* A follow-up gets a screen of its own, so that it is at the top with room for its answer. */}
        <div
          ref={newest}
          className={`flex scroll-mt-16 flex-col gap-6 ${isFollowUp ? "min-h-svh" : "flex-1"}`}
        >
          {turns.slice(-1).map((turn) => (
            <TurnView key={turn.run.id} turn={turn} isLatest />
          ))}
          <div className="sticky bottom-0 mt-auto -mb-4 grid gap-4 bg-background py-4 md:-mb-8">
            {isUnderWay(run.status) ? (
              <div className="flex items-center justify-between gap-4">
                <Marker role="status">
                  <MarkerIcon>
                    <Spinner aria-hidden />
                  </MarkerIcon>
                  <MarkerContent>{activityOf(run)}</MarkerContent>
                </Marker>
                <PendingButton
                  variant="outline"
                  size="sm"
                  pending={stop.isPending}
                  onClick={() => {
                    stop.mutate();
                  }}
                >
                  <Square aria-hidden data-icon="inline-start" />
                  Stop
                </PendingButton>
              </div>
            ) : null}
            {stop.error ? <ErrorText>{explain(stop.error)}</ErrorText> : null}
            <Say conversation={conversation} />
          </div>
        </div>
      </div>
    </Screen>
  );
}

/** One question, what Ask did about it and how that ended. */
function TurnView({ turn, isLatest = false }: { turn: Turn; isLatest?: boolean }) {
  const { workspace } = useShell();
  const { run, question, entries, answer, partial } = turn;
  const isOpen = isUnderWay(run.status);
  return (
    <>
      <Said text={question} />
      {entries.length > 0 ? (
        <Steps entries={entries} isOpen={isOpen || run.status === "paused"} />
      ) : null}
      {partial ? <Markdown workspaceId={workspace.id} text={partial} /> : null}
      {/* Empty until the answer is finished, so that it is announced once and as a whole. */}
      <section aria-label="Answer" aria-live="polite" className="empty:hidden">
        {answer === undefined ? null : <Markdown workspaceId={workspace.id} text={answer} />}
      </section>
      {isOpen ? null : <Ended turn={turn} isLatest={isLatest} />}
    </>
  );
}

/** Something the person wrote. */
function Said({ text }: { text: string }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble variant="muted" align="end">
          <BubbleContent className="whitespace-pre-wrap wrap-anywhere">{text}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/** One box for all a person can say. The server decides what it is, because the run may just have ended. */
function Say({ conversation: { id, run } }: { conversation: Conversation }) {
  const { workspace } = useShell();
  const say = useSay(workspace.id, id);
  const form = useForm({ defaultValues: { text: "" } });
  const isPaused = run.status === "paused";
  const { label, placeholder, action } = isPaused
    ? {
        label: "Message (optional)",
        placeholder: "Add a message, or just continue",
        action: "Continue",
      }
    : isUnderWay(run.status)
      ? { label: "Add a message", placeholder: "Add something while Ask works", action: "Send" }
      : { label: "Follow-up", placeholder: "Ask a follow-up", action: "Ask" };
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit(({ text }) => {
          say.mutate(text.trim() || null, {
            onSuccess: () => {
              // Keeps what the person has typed since.
              if (form.getValues("text") === text) {
                form.reset();
              }
            },
          });
        })(event)
      }
    >
      <Composer
        field={form.register("text", {
          validate: (text) =>
            (isPaused && !text.trim()) ||
            (messageText.safeParse(text).error?.issues[0]?.message ?? true),
        })}
        label={label}
        placeholder={placeholder}
        rows={2}
        error={form.formState.errors.text?.message}
        action={action}
        isActionSpelledOut={isPaused}
        isPending={say.isPending}
      />
      {say.error ? <AskFailed error={say.error} /> : null}
    </form>
  );
}

function Ended({ turn, isLatest }: { turn: Turn; isLatest: boolean }) {
  const { run, entries, partial } = turn;
  const used = run.used && describeUsed(run.used);
  const kept = entries.length > 0 || partial ? " What it found so far stays here." : "";
  return (
    <>
      {run.status === "stopped" ? (
        <Marker role={isLatest ? "status" : undefined} variant="separator">
          <MarkerContent>You stopped this.{kept}</MarkerContent>
        </Marker>
      ) : null}
      {run.reason ? (
        <Alert role="status">
          <CirclePause />
          <AlertTitle>Paused</AlertTitle>
          <AlertDescription>
            {pauseOf(turn)}
            {kept}
          </AlertDescription>
        </Alert>
      ) : null}
      {used ? (
        <Marker>
          <MarkerContent>{used}</MarkerContent>
        </Marker>
      ) : null}
    </>
  );
}

/** Open until the question ends. Afterwards the answer matters more. */
function Steps({ entries, isOpen }: { entries: Array<Entry>; isOpen: boolean }) {
  const [choice, setChoice] = useState<boolean>();
  return (
    <Disclosure label="What Ask looked at" open={choice ?? isOpen} onOpenChange={setChoice}>
      <ol className="mt-2 grid gap-2 border-l pl-4">
        {entries.map((entry, index) => (
          <li key={index} className="grid gap-2">
            <EntryRow entry={entry} />
          </li>
        ))}
      </ol>
    </Disclosure>
  );
}

function EntryRow({ entry }: { entry: Entry }) {
  const { workspace } = useShell();
  const text = entry.text ? <Markdown workspaceId={workspace.id} text={entry.text} /> : null;
  switch (entry.kind) {
    case "step":
      return (
        <>
          {text}
          {entry.lookups.map((lookup, place) => (
            <LookupRow
              key={place}
              lookup={lookup}
              position={"position" in entry ? entry.position : undefined}
              place={place}
            />
          ))}
        </>
      );
    case "message":
      return <Said text={entry.text} />;
    case "continued":
      return (
        <>
          <Marker>
            <MarkerIcon>
              <CirclePause />
            </MarkerIcon>
            <MarkerContent>Paused. {pauseText[entry.reason]} You continued.</MarkerContent>
          </Marker>
          {entry.text ? <Said text={entry.text} /> : null}
        </>
      );
    case "summary":
      return (
        <Disclosure
          label={`From here on, Ask worked with a summary of the first ${
            entry.count === 1 ? "step" : `${entry.count} steps`
          }`}
        >
          <div className="mt-2 border-l pl-4">{text}</div>
        </Disclosure>
      );
  }
}

/** What a lookup was. Once its step is finished, it opens to show what the model got. */
function LookupRow({
  lookup,
  position,
  place,
}: {
  lookup: Lookup;
  position: number | undefined;
  place: number;
}) {
  return (
    <Collapsible>
      <div className="flex items-center gap-1">
        <LookupLine lookup={lookup} />
        {position === undefined ? null : (
          <CollapsibleTrigger
            className="group/trigger"
            render={<Button variant="ghost" size="icon-xs" aria-label="What it got" />}
          >
            <ChevronRight
              aria-hidden
              className="transition-transform group-data-panel-open/trigger:rotate-90"
            />
          </CollapsibleTrigger>
        )}
      </div>
      {position === undefined ? null : (
        <CollapsibleContent>
          <StepResult position={position} place={place} />
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

function StepResult({ position, place }: { position: number; place: number }) {
  const { workspace } = useShell();
  const { conversationId = "" } = useParams();
  const { data, error } = useQuery(stepResultsQuery(workspace.id, conversationId, position));
  if (error && !data) {
    return <ErrorText>{explain(error)}</ErrorText>;
  }
  return (
    <div className="my-2 max-h-96 overflow-y-auto border-l pl-4">
      {data ? (
        <Markdown workspaceId={workspace.id} text={data.results[place] ?? ""} />
      ) : (
        <Spinner />
      )}
    </div>
  );
}

function LookupLine({ lookup }: { lookup: Lookup }) {
  const { workspace } = useShell();
  if (lookup.kind === "search") {
    const { query, found } = lookup;
    return (
      <Marker className="w-auto min-w-0">
        <MarkerIcon>
          <Search />
        </MarkerIcon>
        <MarkerContent>
          Searched for “{query}”
          {found === null ? null : ` · ${found === 1 ? "1 page" : `${found || "no"} pages`}`}
        </MarkerContent>
      </Marker>
    );
  }
  if (lookup.kind === "step") {
    return (
      <Marker className="w-auto min-w-0">
        <MarkerIcon>
          <History />
        </MarkerIcon>
        <MarkerContent>Read an earlier step again</MarkerContent>
      </Marker>
    );
  }
  const { page, isDone } = lookup;
  return (
    <Marker className="w-auto min-w-0">
      <MarkerIcon>
        <FileText />
      </MarkerIcon>
      <MarkerContent>
        {page ? (
          <>
            Read <Link to={pagePath(workspace.id, page.id)}>{page.title}</Link>
          </>
        ) : isDone ? (
          "Tried a page that is not there"
        ) : (
          "Opening a page"
        )}
      </MarkerContent>
    </Marker>
  );
}

import { zodResolver } from "@hookform/resolvers/zod";
import { askInput, endpoints, isUnderWay, messageInput } from "@company/shared";
import type { AskInput, Conversation, Lookup } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CirclePause, FileText, History, Search, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/buttons";
import { Composer } from "@/components/composer";
import { Disclosure } from "@/components/disclosure";
import { ErrorText } from "@/components/feedback";
import { Markdown } from "@/components/markdown";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageContent } from "@/components/ui/message";
import { Spinner } from "@/components/ui/spinner";
import { call, codeOf } from "@/lib/api";
import { activityOf, askPath, conversationPath, pauseOf, threadOf } from "@/lib/ask";
import type { Entry } from "@/lib/ask";
import { describeUsed, explain, explainSay, pauseText } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { conversationQuery, stepResultsQuery } from "@/lib/queries";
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
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 pb-16">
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
      </div>
    </Screen>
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
        ? "An earlier try already sent a different question. Ask now sends this one too."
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
  const { question, entries, answer, partial } = threadOf(conversation);
  const isOpen = isUnderWay(run.status);
  const isPaused = run.status === "paused";
  const stop = useMutation({
    mutationFn: () => call(endpoints.stopRun, { workspaceId: workspace.id, conversationId }, null),
    onSuccess: (stopped) => {
      client.setQueryData(conversationQuery(workspace.id, conversationId).queryKey, stopped);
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
        <Said text={question} />
        {entries.length > 0 ? <Steps entries={entries} isOpen={isOpen || isPaused} /> : null}
        {partial ? <Markdown workspaceId={workspace.id} text={partial} /> : null}
        {/* Empty until the answer is finished, so that it is announced once and as a whole. */}
        <section aria-label="Answer" aria-live="polite" className="empty:hidden">
          {answer === undefined ? null : <Markdown workspaceId={workspace.id} text={answer} />}
        </section>
        {isOpen ? null : (
          <Ended conversation={conversation} hasFindings={entries.length > 0 || Boolean(partial)} />
        )}
        {isOpen || isPaused ? (
          <div className="sticky bottom-0 mt-auto -mb-4 grid gap-4 bg-background py-4 md:-mb-8">
            {isOpen ? (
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
        ) : null}
      </div>
    </Screen>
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

/** Adds to a question that is under way, or continues a paused one with or without a message. */
function Say({ conversation }: { conversation: Conversation }) {
  const { workspace } = useShell();
  const isPaused = conversation.run.status === "paused";
  const say = useSay(workspace.id, conversation);
  const form = useForm({ defaultValues: { text: "" } });
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit(({ text }) => {
          say.mutate(
            { text: text.trim() || null },
            {
              onSuccess: () => {
                form.reset();
              },
            },
          );
        })(event)
      }
    >
      <Composer
        field={form.register("text", {
          validate: (text) =>
            (isPaused && !text.trim()) ||
            (messageInput.shape.text.safeParse(text).error?.issues[0]?.message ?? true),
        })}
        label={isPaused ? "Message (optional)" : "Add a message"}
        placeholder={isPaused ? "Add a message, or just continue" : "Add something while Ask works"}
        rows={2}
        error={form.formState.errors.text?.message}
        action={isPaused ? "Continue" : "Send"}
        isActionSpelledOut={isPaused}
        isPending={say.isPending}
      />
      {say.error ? <ErrorText>{explainSay(say.error)}</ErrorText> : null}
    </form>
  );
}

function Ended({
  conversation,
  hasFindings,
}: {
  conversation: Conversation;
  hasFindings: boolean;
}) {
  const { run } = conversation;
  const used = run.used && describeUsed(run.used);
  const kept = hasFindings ? " What it found so far stays here." : "";
  return (
    <>
      {run.status === "stopped" ? (
        <Marker role="status" variant="separator">
          <MarkerContent>You stopped this.{kept}</MarkerContent>
        </Marker>
      ) : null}
      {run.reason ? (
        <Alert role="status">
          <CirclePause />
          <AlertTitle>Paused</AlertTitle>
          <AlertDescription>
            {pauseOf(conversation)}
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

import { zodResolver } from "@hookform/resolvers/zod";
import { askInput, endpoints, isUnderWay } from "@company/shared";
import type { AskInput, Conversation, Lookup, Reply } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, ChevronRight, CirclePause, FileText, History, Search, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { Markdown } from "@/components/markdown";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldError } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Message, MessageContent } from "@/components/ui/message";
import { Spinner } from "@/components/ui/spinner";
import { call, codeOf } from "@/lib/api";
import { activityOf, askPath, conversationPath, threadOf } from "@/lib/ask";
import { explain, pauseText } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { conversationQuery } from "@/lib/queries";
import { useConversation } from "@/lib/use-conversation";
import { LoadedScreen, useShell } from "@/routes/shell";

export function Ask() {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const textArea = useRef<HTMLTextAreaElement>(null);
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
    textArea.current?.focus();
  }, []);
  const { ref: registerQuestion, ...question } = form.register("question");
  const error = form.formState.errors.question?.message;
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
          <Field data-invalid={error !== undefined}>
            <InputGroup>
              <InputGroupTextarea
                {...question}
                ref={(area) => {
                  registerQuestion(area);
                  textArea.current = area;
                }}
                aria-label="Question"
                aria-invalid={error !== undefined}
                aria-describedby={error ? "question-error" : undefined}
                placeholder="Ask about anything in your pages"
                rows={3}
                onKeyDown={(event) => {
                  // While a word is being composed, Enter picks it.
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (!ask.isPending) {
                      event.currentTarget.form?.requestSubmit();
                    }
                  }
                }}
              />
              <InputGroupAddon align="block-end">
                <InputGroupText>Shift + Enter for a new line</InputGroupText>
                <InputGroupButton
                  type="submit"
                  variant="default"
                  size="icon-sm"
                  className="ml-auto"
                  aria-label="Ask"
                  disabled={ask.isPending}
                  focusableWhenDisabled
                >
                  {ask.isPending ? <Spinner aria-hidden /> : <ArrowUp aria-hidden />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            {error ? <FieldError id="question-error">{error}</FieldError> : null}
          </Field>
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
  const { question, steps, answer, partial } = threadOf(conversation);
  const isOpen = isUnderWay(run.status);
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
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <Message align="end">
          <MessageContent>
            <Bubble variant="muted" align="end">
              <BubbleContent className="whitespace-pre-wrap wrap-anywhere">
                {question}
              </BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
        {steps.length > 0 ? <Steps steps={steps} isUnderWay={isOpen} /> : null}
        {partial ? <Markdown workspaceId={workspace.id} text={partial} /> : null}
        {/* Empty until the answer is finished, so that it is announced once and as a whole. */}
        <section aria-label="Answer" aria-live="polite" className="empty:hidden">
          {answer === undefined ? null : <Markdown workspaceId={workspace.id} text={answer} />}
        </section>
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
        ) : (
          <Ended run={run} hasFindings={steps.length > 0 || Boolean(partial)} />
        )}
        {stop.error ? <ErrorText>{explain(stop.error)}</ErrorText> : null}
      </div>
    </Screen>
  );
}

function Ended({ run, hasFindings }: { run: Conversation["run"]; hasFindings: boolean }) {
  const kept = hasFindings ? " What it found so far stays here." : "";
  if (run.status === "stopped") {
    return (
      <Marker role="status" variant="separator">
        <MarkerContent>You stopped this.{kept}</MarkerContent>
      </Marker>
    );
  }
  return run.reason ? (
    <Alert role="status">
      <CirclePause />
      <AlertTitle>Paused</AlertTitle>
      <AlertDescription>
        {pauseText[run.reason]}
        {kept}
      </AlertDescription>
    </Alert>
  ) : null;
}

/** Open while Ask works. Afterwards the answer matters more. */
function Steps({ steps, isUnderWay: isWorking }: { steps: Array<Reply>; isUnderWay: boolean }) {
  const { workspace } = useShell();
  const [choice, setChoice] = useState<boolean>();
  return (
    <Collapsible open={choice ?? isWorking} onOpenChange={setChoice} className="group/collapsible">
      <CollapsibleTrigger render={<Marker render={<button type="button" />} />}>
        <MarkerContent>What Ask looked at</MarkerContent>
        <ChevronRight
          aria-hidden
          className="transition-transform group-data-open/collapsible:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="mt-2 grid gap-2 border-l pl-4">
          {steps.map(({ text, lookups }, index) => (
            <li key={index} className="grid gap-2">
              {text ? <Markdown workspaceId={workspace.id} text={text} /> : null}
              {lookups.map((lookup, place) => (
                <LookupRow key={place} lookup={lookup} />
              ))}
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

function LookupRow({ lookup }: { lookup: Lookup }) {
  const { workspace } = useShell();
  if (lookup.kind === "search") {
    const { query, found } = lookup;
    return (
      <Marker>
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
      <Marker>
        <MarkerIcon>
          <History />
        </MarkerIcon>
        <MarkerContent>Read an earlier step again</MarkerContent>
      </Marker>
    );
  }
  const { page, isDone } = lookup;
  return (
    <Marker>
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

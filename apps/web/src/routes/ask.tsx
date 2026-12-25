import { zodResolver } from "@hookform/resolvers/zod";
import { askInput, endpoints, isUnderWay } from "@company/shared";
import type { AskInput, Conversation, Lookup, Reply } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, Search } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { ErrorText, Loaded, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Markdown } from "@/components/markdown";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, TextArea } from "@/components/ui/field";
import { call, codeOf } from "@/lib/api";
import { activityOf, askPath, conversationPath, threadOf } from "@/lib/ask";
import { explain, pauseText } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { conversationQuery } from "@/lib/queries";
import { useConversation } from "@/lib/use-conversation";
import { useShell } from "@/routes/shell";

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
  return (
    <>
      <Heading title="Ask" workspace={workspace.name} />
      <p className="mt-3 text-muted">
        Answers come from the pages you can read. Only you see what you ask.
      </p>
      <form
        noValidate
        className="mt-10 grid gap-6"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            ask.mutate(input);
          })(event)
        }
      >
        <Field label="Question" error={form.formState.errors.question?.message}>
          {(control) => <TextArea {...control} {...form.register("question")} rows={4} />}
        </Field>
        {ask.error ? <AskFailed error={ask.error} /> : null}
        <div>
          <Button type="submit" pending={ask.isPending}>
            Ask
          </Button>
        </div>
      </form>
    </>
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
            <Link to={`/w/${workspace.id}/settings/models`} className="underline">
              Choose one in Models
            </Link>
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
    <Loaded query={useConversation(workspace.id, conversationId)} workspace={workspace}>
      {(conversation) => <Thread key={conversation.id} conversation={conversation} />}
    </Loaded>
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
    <>
      <Heading title="Ask" workspace={workspace.name} />
      <p className="mt-6 rounded-lg bg-panel px-4 py-3 whitespace-pre-wrap wrap-anywhere">
        {question}
      </p>
      {steps.length > 0 ? <Steps steps={steps} isOpen={isOpen} /> : null}
      {partial ? (
        <div className="mt-8">
          <Markdown workspaceId={workspace.id} text={partial} />
        </div>
      ) : null}
      {/* Empty until the answer is finished, so that it is announced once and as a whole. */}
      <section aria-label="Answer" aria-live="polite" className="mt-8">
        {answer === undefined ? null : (
          <Markdown
            workspaceId={workspace.id}
            text={answer || "The model finished without writing an answer."}
          />
        )}
      </section>
      {isOpen ? (
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <Button
            variant="outline"
            pending={stop.isPending}
            onClick={() => {
              stop.mutate();
            }}
          >
            Stop
          </Button>
          <p role="status" className="min-w-0 text-nav text-muted wrap-anywhere">
            {activityOf(run)}
          </p>
        </div>
      ) : (
        <Ended
          run={run}
          isStoppedHere={stop.isSuccess}
          hasFindings={steps.length > 0 || Boolean(partial)}
        />
      )}
      {stop.error ? <ErrorText>{explain(stop.error)}</ErrorText> : null}
    </>
  );
}

function Ended({
  run,
  isStoppedHere,
  hasFindings,
}: {
  run: Conversation["run"];
  isStoppedHere: boolean;
  hasFindings: boolean;
}) {
  const { workspace } = useShell();
  const kept = hasFindings ? " What it found so far stays here." : "";
  const stopped = `You stopped this.${kept}`;
  return (
    <>
      {run.status === "stopped" && isStoppedHere ? <Notice>{stopped}</Notice> : null}
      {run.status === "stopped" && !isStoppedHere ? (
        <p className="mt-6 text-nav text-muted">{stopped}</p>
      ) : null}
      {run.reason ? (
        <p role="status" className="mt-6 rounded-lg bg-accent-faint px-4 py-3 text-nav">
          <strong className="font-semibold">Paused.</strong> {pauseText[run.reason]}
          {kept}
        </p>
      ) : null}
      <Link to={askPath(workspace.id)} className={`mt-8 ${buttonVariants({ variant: "outline" })}`}>
        Ask another question
      </Link>
    </>
  );
}

/** Folds up once there is something else to read. */
function Steps({ steps, isOpen }: { steps: Array<Reply>; isOpen: boolean }) {
  const { workspace } = useShell();
  return (
    <details open={isOpen} className="mt-6 text-nav">
      <summary className="cursor-pointer text-muted">What Ask looked at</summary>
      <ol className="mt-3 grid gap-2">
        {steps.map(({ text, lookups }, index) => (
          <li key={index} className="grid gap-2">
            {text ? <Markdown workspaceId={workspace.id} text={text} /> : null}
            {lookups.map((lookup, place) => (
              <LookupRow key={place} lookup={lookup} />
            ))}
          </li>
        ))}
      </ol>
    </details>
  );
}

function LookupRow({ lookup }: { lookup: Lookup }) {
  const { workspace } = useShell();
  if (lookup.kind === "search") {
    const { query, found } = lookup;
    return (
      <p className="flex items-start gap-2.5 text-secondary">
        <Search aria-hidden className="mt-1 size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          Searched for “{query}”
          {found === null ? null : ` · ${found === 1 ? "1 page" : `${found || "no"} pages`}`}
        </span>
      </p>
    );
  }
  const { page, isDone } = lookup;
  return (
    <p className="flex items-start gap-2.5 text-secondary">
      <FileText aria-hidden className="mt-1 size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">
        {page ? (
          <>
            Read{" "}
            <Link
              to={pagePath(workspace.id, page.id)}
              className="rounded-sm text-accent underline-offset-4 hover:underline"
            >
              {page.title}
            </Link>
          </>
        ) : isDone ? (
          "Tried a page that is not there"
        ) : (
          "Opening a page"
        )}
      </span>
    </p>
  );
}

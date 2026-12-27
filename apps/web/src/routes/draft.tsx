import {
  ANSWER_LENGTH,
  answerDraftInput,
  endpoints,
  saveDraftInput,
  SKILL_BODY_LENGTH,
} from "@company/shared";
import type { DraftProblem, Recording, SaveDraftInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, RotateCcw, Save, Send, SkipForward, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { KeptText } from "@/components/kept-text";
import { LeaveGuard } from "@/components/leave-guard";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { agentPath, agentsPath } from "@/lib/agents";
import { call } from "@/lib/api";
import { conversationPath } from "@/lib/ask";
import { formDraft } from "@/lib/leaving";
import { draftProblems, explain, formatInstant } from "@/lib/messages";
import { agentQuery, recordingQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

const KEPT_MS = 24 * 60 * 60 * 1000;

/** The draft of a skill beside what its person did while they recorded. */
export function DraftScreen() {
  const { workspace } = useShell();
  const { agentId = "", conversationId = "", recordingId = "" } = useParams();
  const agent = useQuery(agentQuery(workspace.id, agentId));
  const recording = useQuery({
    ...recordingQuery(workspace.id, recordingId),
    refetchInterval: ({ state }) => (state.data?.draft.state === "writing" ? 1000 : false),
  });
  const thread = conversationPath(workspace.id, agentId, conversationId);
  return (
    <Loaded
      query={agent}
      workspace={workspace}
      frame={(state) => (
        <Screen>
          {state}
          <KeptText />
        </Screen>
      )}
    >
      {({ name }) => (
        <Screen
          title="Draft skill"
          workspace={workspace.name}
          trail={[
            { label: "Agents", to: agentsPath(workspace.id) },
            { label: name, to: agentPath(workspace.id, agentId) },
          ]}
          isFilled
          actions={
            <LinkButton icon={MessageSquare} to={thread} variant="outline" size="sm">
              Thread
            </LinkButton>
          }
        >
          <Loaded
            query={recording}
            workspace={workspace}
            frame={(state) => (
              <div className="h-full overflow-y-auto px-4 pb-16 md:px-7">
                {state}
                <KeptText />
              </div>
            )}
          >
            {(it) => (
              <div className="h-full overflow-y-auto lg:overflow-hidden">
                <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-4 pt-4 pb-16 md:px-7 lg:h-full lg:grid-cols-5 lg:grid-rows-1 lg:py-0">
                  <div className="grid grid-cols-1 content-start gap-6 wrap-anywhere lg:col-span-3 lg:overflow-y-auto lg:px-1 lg:pt-4 lg:pb-16">
                    <p className="text-sm text-muted-foreground">
                      Only you see this draft and what you recorded. You can open both until{" "}
                      {formatInstant(new Date(Date.parse(it.at) + KEPT_MS).toISOString())}. Runhall
                      deletes them when you save or discard the draft, and otherwise within an hour
                      after that time.
                    </p>
                    <DraftState recording={it} thread={thread} />
                  </div>
                  <Actions actions={it.actions} />
                </div>
              </div>
            )}
          </Loaded>
        </Screen>
      )}
    </Loaded>
  );
}

function DraftState({ recording, thread }: { recording: Recording; thread: string }) {
  const { draft } = recording;
  switch (draft.state) {
    case "writing":
      return (
        <>
          <p role="status" className="flex items-center gap-2">
            <Spinner aria-hidden />
            Writing a draft from what you did…
          </p>
          <Buttons>
            <Discard recording={recording} thread={thread} />
          </Buttons>
        </>
      );
    case "failed":
      return <Failed recording={recording} problem={draft.problem} thread={thread} />;
    case "asking":
      return <OneQuestion recording={recording} question={draft.question} thread={thread} />;
    case "ready":
      return <DraftForm key={recording.id} recording={recording} draft={draft} thread={thread} />;
  }
}

const Buttons = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
);

/** Shows what the server says the draft is after a change. */
function useDraftChange<Input>(recordingId: string, send: (input: Input) => Promise<Recording>) {
  const { workspace } = useShell();
  const client = useQueryClient();
  return useChange(workspace.id, async (input: Input) => {
    const { queryKey } = recordingQuery(workspace.id, recordingId);
    const changed = await send(input);
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, changed);
    return changed;
  });
}

function Failed({
  recording,
  problem,
  thread,
}: {
  recording: Recording;
  problem: DraftProblem;
  thread: string;
}) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, recordingId: recording.id };
  const retry = useDraftChange(recording.id, () => call(endpoints.retryDraft, target, null));
  return (
    <>
      <ErrorText>{retry.error ? explain(retry.error) : draftProblems[problem]}</ErrorText>
      <Buttons>
        <PendingButton
          icon={RotateCcw}
          pending={retry.isPending}
          onClick={() => {
            retry.mutate();
          }}
        >
          Try again
        </PendingButton>
        <Discard recording={recording} thread={thread} />
      </Buttons>
    </>
  );
}

function OneQuestion({
  recording,
  question,
  thread,
}: {
  recording: Recording;
  question: string;
  thread: string;
}) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, recordingId: recording.id };
  const [answer, setAnswer] = useState("");
  const [problem, setProblem] = useState<string>();
  const change = useDraftChange(recording.id, (input: { answer: string }) =>
    call(endpoints.answerDraft, target, input),
  );
  const [guard] = useState(formDraft);
  useEffect(() => {
    guard.set(answer.trim() !== "", answer);
  }, [guard, answer]);
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const checked = answerDraftInput.safeParse({ answer });
        const issue = checked.data?.answer === "" ? "Write an answer, or skip it." : undefined;
        setProblem(checked.error?.issues[0]?.message ?? issue);
        if (checked.data?.answer) {
          change.mutate(checked.data);
        } else {
          event.currentTarget.querySelector("textarea")?.focus();
        }
      }}
    >
      <LeaveGuard draft={guard} />
      <FormField
        label={question}
        hint={`Leave out passwords and codes. Up to ${ANSWER_LENGTH.toLocaleString("en")} characters.`}
        error={problem}
      >
        {(control) => (
          <Textarea
            {...control}
            value={answer}
            readOnly={change.isPending}
            onChange={({ target: { value } }) => {
              setProblem(undefined);
              setAnswer(value);
            }}
          />
        )}
      </FormField>
      {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
      <Buttons>
        <PendingButton
          icon={Send}
          type="submit"
          pending={change.isPending && change.variables.answer !== ""}
          disabled={change.isPending}
        >
          Answer
        </PendingButton>
        <PendingButton
          icon={SkipForward}
          type="button"
          variant="outline"
          pending={change.isPending && change.variables.answer === ""}
          disabled={change.isPending}
          onClick={() => {
            change.mutate({ answer: "" });
          }}
        >
          Skip
        </PendingButton>
        <Discard
          recording={recording}
          thread={thread}
          onDone={() => {
            guard.set(false);
          }}
        />
      </Buttons>
    </form>
  );
}

/** From top to bottom. */
const fields = ["name", "description", "body"];

function DraftForm({
  recording,
  draft,
  thread,
}: {
  recording: Recording;
  draft: Extract<Recording["draft"], { state: "ready" }>;
  thread: string;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { name, description, body } = draft;
  const [text, setText] = useState({ name, description, body });
  const [skillId] = useState(() => crypto.randomUUID());
  const [problems, setProblems] = useState<Partial<Record<string, string>>>({});
  const isChanged = text.name !== name || text.description !== description || text.body !== body;
  const [guard] = useState(formDraft);
  useEffect(() => {
    guard.set(isChanged, [text.name, text.description, text.body].join("\n\n"));
  }, [guard, isChanged, text]);
  const save = useChange(workspace.id, async (input: SaveDraftInput) => {
    const target = { workspaceId: workspace.id, recordingId: recording.id };
    await call(endpoints.saveDraft, target, input);
    guard.set(false);
    // Leaves before everything loads again, because the draft is gone.
    await navigate(thread);
    toast.success("Skill saved.");
  });
  const change = (part: Partial<typeof text>) => {
    setProblems({});
    setText({ ...text, ...part });
  };
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        // STEP 15, SECOND HALF: the form of skills asks who can use it.
        const { data, error } = saveDraftInput.safeParse({ ...text, skillId, isMine: true });
        const first = fields.find((field) => error?.issues.some(({ path }) => path[0] === field));
        setProblems(
          Object.fromEntries((error?.issues ?? []).map((it) => [String(it.path[0]), it.message])),
        );
        if (data) {
          save.mutate(data);
        } else {
          event.currentTarget.querySelector<HTMLElement>(`[name=${first}]`)?.focus();
        }
      }}
    >
      <LeaveGuard draft={guard} />
      <fieldset disabled={save.isPending} className="contents">
        <FormField
          label="Name"
          hint="Small letters and digits, with a hyphen between words."
          error={problems.name}
        >
          {(control) => (
            <Input
              {...control}
              name="name"
              value={text.name}
              onChange={({ target: { value } }) => {
                change({ name: value });
              }}
            />
          )}
        </FormField>
        <FormField
          label="Description"
          hint="What it does and when an agent should use it."
          error={problems.description}
        >
          {(control) => (
            <Textarea
              {...control}
              name="description"
              value={text.description}
              onChange={({ target: { value } }) => {
                change({ description: value });
              }}
            />
          )}
        </FormField>
        <FormField
          label="Instructions"
          hint={`Check the steps against what you did. Up to ${SKILL_BODY_LENGTH.toLocaleString("en")} characters.`}
          error={problems.body}
        >
          {(control) => (
            <Textarea
              {...control}
              className="min-h-80"
              name="body"
              value={text.body}
              onChange={({ target: { value } }) => {
                change({ body: value });
              }}
            />
          )}
        </FormField>
      </fieldset>
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      <Buttons>
        <PendingButton icon={Save} type="submit" pending={save.isPending}>
          Save
        </PendingButton>
        <Discard
          recording={recording}
          thread={thread}
          onDone={() => {
            guard.set(false);
          }}
        />
      </Buttons>
    </form>
  );
}

function Discard({
  recording: { id: recordingId },
  thread,
  onDone,
}: {
  recording: Recording;
  thread: string;
  /** Before it leaves for the thread. */
  onDone?: () => void;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const navigate = useNavigate();
  const [isAsked, setIsAsked] = useState(false);
  const discard = useChange(workspaceId, async () => {
    await call(endpoints.discardRecording, { workspaceId, recordingId }, null);
    onDone?.();
    await navigate(thread);
  });
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          discard.reset();
          setIsAsked(true);
        }}
      >
        <Trash2 aria-hidden data-icon="inline-start" />
        Discard
      </Button>
      <Confirm
        isOpen={isAsked}
        onOpenChange={setIsAsked}
        icon={Trash2}
        title="Discard this draft?"
        body="Runhall deletes the draft and what you recorded. Nobody can undo this."
        action="Discard"
        mutation={discard}
        onDone={() => {
          toast.success("Draft discarded.");
        }}
      />
    </>
  );
}

function Actions({ actions }: { actions: Recording["actions"] }) {
  return (
    <section
      aria-labelledby="actions"
      className="grid content-start gap-3 text-sm lg:col-span-2 lg:overflow-y-auto lg:pt-4 lg:pb-16"
    >
      <h2 id="actions" className="font-medium">
        What you did
      </h2>
      <ol className="grid gap-2 wrap-anywhere">
        {actions.map(({ url, text }, index) => (
          // Two actions can be the same, and their order never changes.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={index} className="grid gap-1">
            {url !== actions[index - 1]?.url && !text.startsWith("Open ") ? (
              <span className="text-muted-foreground">{url}</span>
            ) : null}
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

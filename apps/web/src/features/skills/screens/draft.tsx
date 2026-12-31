import { ANSWER_LENGTH, answerDraftInput, endpoints } from "@company/shared";
import type { Audience, DraftProblem, Recording } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, MessageSquare, RotateCcw, Save, Send, SkipForward, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { KeptText } from "@/components/common/kept-text";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { agentQuery } from "@/features/agents/api/queries";
import { agentPath, agentsPath } from "@/features/agents/model/agents";
import { conversationQuery } from "@/features/chat/api/queries";
import { conversationPath } from "@/features/chat/model/conversations";
import { isAboutUsage } from "@/features/chat/model/pauses";
import { devicesQuery } from "@/features/devices/api/queries";
import { recordingQuery } from "@/features/skills/api/queries";
import { AudienceField } from "@/features/skills/components/audience-field";
import { SkillForm } from "@/features/skills/components/skill-form";
import { encodeText, isChosen, isSameSkill, skillPath } from "@/features/skills/model/skills";
import type { AudienceChoice, SkillValues } from "@/features/skills/model/skills";
import { explainDraft } from "@/features/skills/model/wording";
import { ManageUsage } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";
import { formDraft } from "@/lib/leaving";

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
      {({ name, access }) => (
        <Screen
          title="Draft skill"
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
                    <DraftState
                      recording={it}
                      thread={thread}
                      isPrivate={access.kind === "private"}
                    />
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

function DraftState({
  recording,
  thread,
  isPrivate,
}: {
  recording: Recording;
  thread: string;
  isPrivate: boolean;
}) {
  const { draft } = recording;
  switch (draft.state) {
    case "writing":
      return (
        <>
          <Writing conversationId={recording.conversationId} />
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
      return (
        <DraftForm
          key={recording.id}
          recording={recording}
          draft={draft}
          thread={thread}
          isPrivate={isPrivate}
        />
      );
  }
}

/** The draft is written where its thread runs, so it waits for that computer too. */
function Writing({ conversationId }: { conversationId: string }) {
  const { workspace } = useShell();
  const { data: thread } = useQuery(conversationQuery(workspace.id, conversationId));
  const deviceId = thread?.model && "deviceId" in thread.model ? thread.model.deviceId : null;
  const { data } = useQuery({ ...devicesQuery(workspace.id), enabled: deviceId !== null });
  const device = data?.devices.find(({ id }) => id === deviceId);
  return (
    <p role="status" className="flex items-center gap-2 wrap-anywhere">
      {device && !device.isOnline ? (
        <>
          <Laptop aria-hidden className="size-4 shrink-0" />
          Waiting for {device.name}
        </>
      ) : (
        <>
          <Spinner aria-hidden />
          Writing a draft from what you did…
        </>
      )}
    </p>
  );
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
      <ErrorText>{retry.error ? explain(retry.error) : explainDraft(problem)}</ErrorText>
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
        {isAboutUsage(problem) ? <ManageUsage /> : null}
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

function DraftForm({
  recording,
  draft: { name, description, body },
  thread,
  isPrivate,
}: {
  recording: Recording;
  draft: Extract<Recording["draft"], { state: "ready" }>;
  thread: string;
  /** Whether the agent it was shown to can use a skill that only this person sees. */
  isPrivate: boolean;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [written] = useState<SkillValues>({ name, description, body, files: [] });
  const [values, setValues] = useState(written);
  const [audience, setAudience] = useState<AudienceChoice>({ kind: isPrivate ? "mine" : "team" });
  // The same for every try, so that sending again after a lost answer adds one.
  const [skillId] = useState(() => crypto.randomUUID());
  const isChanged = !isSameSkill(values, written);
  const [guard] = useState(formDraft);
  useEffect(() => {
    guard.set(isChanged, [values.name, values.description, values.body].join("\n\n"));
  }, [guard, isChanged, values]);
  const save = useChange(workspace.id, async (audience: Audience) => {
    const target = { workspaceId: workspace.id, recordingId: recording.id };
    const files = values.files.map((file) => ({
      ...file,
      content: file.content ?? encodeText(""),
    }));
    const skill = await call(endpoints.saveDraft, target, { ...values, skillId, audience, files });
    guard.set(false);
    // Leaves before everything loads again, because the draft is gone.
    await navigate(skillPath(workspace.id, skill.id));
    toast.success(`${skill.name} is ready.`);
  });
  return (
    <>
      <p className="text-sm">Check the steps against what you did before you save.</p>
      <SkillForm
        values={values}
        isLocked={save.isPending}
        onChange={(change) => {
          setValues((now) => ({ ...now, ...change }));
        }}
        onSubmit={() => {
          if (isChosen(audience)) {
            save.mutate(audience);
          }
        }}
        after={<AudienceField value={audience} onChange={setAudience} />}
      >
        <LeaveGuard draft={guard} />
        {save.error ? (
          <ErrorText>
            {codeOf(save.error) === "already_created"
              ? "An earlier try already saved this draft, before you changed it. You find it under Skills."
              : explain(save.error)}
          </ErrorText>
        ) : null}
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
      </SkillForm>
    </>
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

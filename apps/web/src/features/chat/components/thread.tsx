import { endpoints, isPlanPause, isUnderWay, mayChangeModel } from "@company/shared";
import type { Conversation, Task, ThreadModel } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { agentQuery, agentsQuery } from "@/features/agents/api/queries";
import { conversationQuery } from "@/features/chat/api/queries";
import { useConversation, useSay } from "@/features/chat/api/stream";
import { Chat } from "@/features/chat/components/chat";
import { Audience } from "@/features/chat/components/composer/audience";
import { CompanyButton, ContinueOnCompany } from "@/features/chat/components/continue-on-company";
import type { Interrupted } from "@/features/chat/components/continue-on-company";
import { SendFailed } from "@/features/chat/components/send-failed";
import {
  activityOf,
  interruptionOf,
  mayCostAgain,
  mergeResponse,
  messagesOf,
  turnsOf,
} from "@/features/chat/model/conversations";
import { pauseText } from "@/features/chat/model/pauses";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { ComputerPanel, ComputerSpace } from "@/features/computers/parts/computer-panel";
import { markSeen } from "@/features/inbox/api/mark-seen";
import { inboxQuery } from "@/features/inbox/api/queries";
import { modelChoicesQuery } from "@/features/models/api/queries";
import {
  ModelName,
  ModelPicker,
  sourceIdOf,
  sourcesOf,
  stillOffered,
  usesChatGpt,
  withoutDevices,
  withoutNewCosts,
} from "@/features/models/parts/model-picker";
import { WaitingRequests } from "@/features/requests/parts/waiting-requests";
import { skillsQuery } from "@/features/skills/api/queries";
import { threadsKey } from "@/features/threads/api/queries";
import { ThreadBar } from "@/features/threads/parts/thread-bar";
import { ChatGptPlan } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export function Thread({
  conversation,
  isPublic = false,
}: {
  conversation: Conversation;
  /** Whether it is with a public agent, where a thread is shared or only for one person. */
  isPublic?: boolean;
}) {
  const { me, workspace } = useShell();
  const client = useQueryClient();
  const { id: conversationId, agent, run } = conversation;
  const [task, setTask] = useState<Task & { from: string }>();
  const isTask = conversation.events[0]?.kind === "task";
  const authors =
    conversation.shared || conversation.events.some((event) => "for" in event && event.for)
      ? { me: me.user.id, names: { [me.user.id]: me.user.name, ...conversation.names } }
      : undefined;
  const agentId = agent.id;
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const all = choices.data && sourcesOf(choices.data, conversation.shared);
  const isNoneLeft = all?.length === 0;
  const [picked, setPicked] = useState<ThreadModel | null>(null);
  const [interrupted, setInterrupted] = useState<Interrupted>();
  const isWorking = isUnderWay(run.status);
  // Its device may say that it is signed out, and then offers nothing until Continue tried it again.
  const refusal = isPlanPause(run.reason) ? run.reason : null;
  const signedOut =
    refusal?.because === "signed_out" &&
    refusal.device === conversation.device &&
    conversation.model &&
    "deviceId" in conversation.model &&
    conversation.model.harness === refusal.harness
      ? sourceIdOf(conversation.model)
      : null;
  const isHeld = run.waitsForDevice || refusal !== null;
  const model = isHeld ? conversation.model : stillOffered(all, conversation.model);
  const { device } = conversation;
  const isBack =
    !isWorking &&
    run.status !== "paused" &&
    conversation.events.some(({ kind }) => kind === "company");
  const mayPick = !model || mayChangeModel(run.reason) || isBack;
  // Work that is not done leaves its device for a model that the workspace pays in a dialog of its own.
  const isOnDevice = device !== null && (isWorking || run.status === "paused");
  const current = isOnDevice ? conversation.model : model;
  const sources =
    all && current && ("deviceId" in current || isBack) ? withoutNewCosts(all, current) : all;
  const mayLeave =
    device !== null &&
    (run.waitsForDevice || (run.status === "paused" && (!model || mayChangeModel(run.reason)))) ? (
      <CompanyButton
        onClick={() => {
          setInterrupted({ runId: run.id, claim: run.claim, device });
        }}
      />
    ) : null;
  const say = useSay(workspace.id, conversationId, mayPick ? picked : null, () => {
    setPicked(null);
  });
  const hasTasks = conversation.tasks.some((it) => it.open);
  const isWaiting = conversation.requests.some((it) => it.state === "open");
  // The sidebar and the line above the thread say at once that it started, paused, waits or ended.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: threadsKey(workspace.id) });
  }, [client, workspace.id, run.id, run.status, hasTasks, isWaiting]);
  const { data: through } = useQuery({
    ...inboxQuery(workspace.id),
    select: ({ news }) => news.find(({ thread }) => thread.id === conversationId)?.items[0]?.at,
  });
  // Whoever looks at the thread has seen what happened in it, so it is no news in their inbox.
  useEffect(() => {
    if (!through) {
      return;
    }
    const read = async () => {
      if (document.visibilityState === "visible") {
        markSeen(client, workspace.id, conversationId, through);
        // The inbox can know of something that is not on this screen yet.
        const { queryKey } = conversationQuery(workspace.id, conversationId);
        await client.refetchQueries({ queryKey }, { throwOnError: true });
        const target = { workspaceId: workspace.id, conversationId };
        await call(endpoints.readThread, target, { through });
        await client.invalidateQueries({ queryKey: inboxQuery(workspace.id).queryKey });
      }
    };
    const look = () => {
      // If this fails, the next load of the inbox brings the news back, and this runs again.
      read().catch(() => {
        markSeen(client, workspace.id, conversationId, "");
      });
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
    };
  }, [client, workspace.id, conversationId, through]);
  const lessons = conversation.events.filter(
    ({ kind }) => kind === "learned" || kind === "undone",
  ).length;
  // A skill it just learned can be started with /, and its new name stands everywhere.
  useEffect(() => {
    if (lessons > 0) {
      for (const { queryKey } of [
        skillsQuery(workspace.id),
        agentsQuery(workspace.id),
        agentQuery(workspace.id, agentId),
      ]) {
        void client.invalidateQueries({ queryKey });
      }
    }
  }, [client, workspace.id, agentId, lessons]);
  const stop = useMutation({
    mutationFn: () =>
      call(endpoints.stopRun, { workspaceId: workspace.id, conversationId }, { runId: run.id }),
    onSuccess: (stopped) => {
      const { queryKey } = conversationQuery(workspace.id, conversationId);
      client.setQueryData(queryKey, (saved) => mergeResponse(saved, stopped));
    },
  });
  const waitsFor = run.waitsForDevice ? (device ?? undefined) : undefined;
  const turns = turnsOf(conversation);
  const latest = turns.at(-1);
  const interruption = latest && interruptionOf(latest);
  return (
    <TaskContext value={{ conversation, open: (row, from) => setTask({ ...row, from }) }}>
      <div className="flex h-full min-h-0 flex-col">
        {isTask ? null : <ThreadBar conversationId={conversationId} began={turns[0]?.began} />}
        <ComputerSpace>
          <Chat
            messages={messagesOf(turns)}
            activity={
              waitsFor
                ? `Waiting for ${waitsFor}. Work continues automatically when it’s back.`
                : isWorking
                  ? activityOf(run)
                  : hasTasks
                    ? "Waiting for tasks"
                    : undefined
            }
            waitsFor={waitsFor}
            ending={
              interruption
                ? `${interruption.title}. ${interruption.text}`
                : latest?.question === undefined
                  ? undefined
                  : isWaiting
                    ? "A request is waiting for you."
                    : "The answer is ready."
            }
            authors={authors}
            composer={{
              agentId,
              shared: conversation.shared,
              placeholder: waitsFor
                ? "Add something for when it continues"
                : isWorking
                  ? `Add something while ${agent.name} works`
                  : run.status === "paused"
                    ? "Add a message to continue with"
                    : conversation.shared
                      ? `Write to ${agent.name}, or use @ for an agent or teammate`
                      : `Write to ${agent.name}`,
              plan: usesChatGpt(
                all?.filter(({ id }) => id !== signedOut),
                picked ?? model,
              ) ? (
                <ChatGptPlan />
              ) : null,
              audience: isPublic ? <Audience isShared={conversation.shared} /> : null,
              model:
                !all || !sources ? null : model && !(mayPick && sources.length > 0) ? (
                  <ModelName sources={all} value={model} />
                ) : (
                  <ModelPicker
                    sources={sources}
                    preferred={choices.data.default}
                    value={picked ?? model}
                    hint={withoutDevices(choices.data, conversation.shared)}
                    onOpen={() => void choices.refetch()}
                    onChange={(next) => {
                      setPicked(next);
                      // It was about the one before.
                      if (say.isError) {
                        say.reset();
                      }
                    }}
                  />
                ),
            }}
            waiting={
              <>
                <ComputerPanel
                  key={conversationId}
                  conversationId={conversationId}
                  agent={agent}
                  working={isWorking}
                />
                <WaitingRequests threadId={conversationId} requests={conversation.requests} />
                {run.reason && mayCostAgain(run) ? (
                  <Alert>
                    <TriangleAlert />
                    <AlertDescription>{pauseText(run.reason)}</AlertDescription>
                  </Alert>
                ) : null}
              </>
            }
            error={
              model === null &&
              !picked &&
              !isOnDevice &&
              (run.reason !== "model_removed" || isNoneLeft) ? (
                <Alert>
                  <TriangleAlert />
                  <AlertDescription>
                    {latest?.history.length
                      ? "This thread has no model. "
                      : "The model of this thread was removed, or its device was disconnected. "}
                    {isNoneLeft
                      ? `${workspace.owner.name} owns this workspace and can add one.`
                      : "Pick one to go on."}
                  </AlertDescription>
                </Alert>
              ) : say.error ? (
                <SendFailed error={say.error} />
              ) : stop.error ? (
                <ErrorText>{explain(stop.error)}</ErrorText>
              ) : null
            }
            isPublic={agent.kind === "public"}
            send={say.mutateAsync}
            stop={stop.mutateAsync}
            resume={
              run.status === "paused"
                ? () => {
                    say.mutate({ text: null, files: [], skills: [] });
                  }
                : undefined
            }
            needsModel={!model && !picked}
            leave={mayLeave}
          />
        </ComputerSpace>
      </div>
      {interrupted ? (
        <ContinueOnCompany
          conversation={conversation}
          interrupted={interrupted}
          request={turns.findLast(({ question }) => question !== undefined)?.question}
          onClose={() => {
            setInterrupted(undefined);
          }}
        />
      ) : null}
      <Sheet
        open={!!task}
        onOpenChange={(open) => {
          if (!open) {
            setTask(undefined);
          }
        }}
      >
        {task?.conversationId ? (
          <SheetContent className="bg-background data-[side=right]:w-full data-[side=right]:sm:max-w-xl md:has-[aside]:data-[side=right]:max-w-6xl">
            <SheetHeader className="border-b pr-12 wrap-anywhere">
              <SheetTitle>
                {task.agent.name} · {task.title}
              </SheetTitle>
              <SheetDescription>Task from {task.from}</SheetDescription>
            </SheetHeader>
            <TaskThread key={task.id} id={task.conversationId} />
          </SheetContent>
        ) : null}
      </Sheet>
    </TaskContext>
  );
}

function TaskThread({ id }: { id: string }) {
  const { workspace } = useShell();
  const query = useConversation(workspace.id, id);
  // Its agent reads with roles that this person does not have.
  if (codeOf(query.error) === "not_found") {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        You cannot open this task. Its agent reads pages that you cannot read. Ask someone who can
        open it to pick a model if it needs one.
      </p>
    );
  }
  return (
    <Loaded query={query}>
      {(conversation) => <Thread conversation={conversation} isPublic />}
    </Loaded>
  );
}

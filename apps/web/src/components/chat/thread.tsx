import { endpoints, isUnderWay } from "@company/shared";
import type { AskModel, Conversation, Task } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { ComputerPanel, ComputerSpace } from "@/components/computer-panel";
import { Audience } from "@/components/chat/audience";
import { Chat } from "@/components/chat/chat";
import { ModelName, ModelPicker } from "@/components/chat/model-picker";
import { WaitingRequests } from "@/components/chat/request-card";
import { SendFailed } from "@/components/chat/send-failed";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { TaskContext } from "@/components/chat/task-group";
import { ThreadBar } from "@/components/chat/thread-bar";
import { ErrorText, Loaded } from "@/components/feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { call, codeOf } from "@/lib/api";
import { activityOf, interruptionOf, mergeResponse, messagesOf, turnsOf } from "@/lib/ask";
import { explain, pauseText } from "@/lib/messages";
import {
  agentQuery,
  agentsQuery,
  conversationQuery,
  inboxQuery,
  modelChoicesQuery,
  skillsQuery,
  threadsKey,
} from "@/lib/queries";
import { useConversation, useSay } from "@/lib/use-conversation";
import { useShell } from "@/routes/shell";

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
  const agentId = agent?.id ?? null;
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const isNoneLeft = choices.data?.endpoints.length === 0;
  const [picked, setPicked] = useState<AskModel | null>(null);
  const say = useSay(workspace.id, conversationId, conversation.model ? null : picked, () => {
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
        const inboxKey = inboxQuery(workspace.id).queryKey;
        client.setQueryData(
          inboxKey,
          (inbox) =>
            inbox && {
              ...inbox,
              news: inbox.news.filter(({ thread }) => thread.id !== conversationId),
            },
        );
        // The inbox can know of something that is not on this screen yet.
        const { queryKey } = conversationQuery(workspace.id, conversationId);
        await client.refetchQueries({ queryKey }, { throwOnError: true });
        const target = { workspaceId: workspace.id, conversationId };
        await call(endpoints.readThread, target, { through });
        await client.invalidateQueries({ queryKey: inboxKey });
      }
    };
    const look = () => {
      // If this fails, the next load of the inbox brings the news back, and this runs again.
      read().catch(() => undefined);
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
    if (lessons > 0 && agentId) {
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
  const isWorking = isUnderWay(run.status);
  const turns = turnsOf(conversation);
  const latest = turns.at(-1);
  const interruption = latest && interruptionOf(latest);
  return (
    <TaskContext value={{ conversation, open: (row, from) => setTask({ ...row, from }) }}>
      <div className="flex h-full min-h-0 flex-col">
        {isTask ? null : <ThreadBar conversationId={conversationId} />}
        <ComputerSpace>
          <Chat
            messages={messagesOf(turns)}
            activity={isWorking ? activityOf(run) : hasTasks ? "Waiting for tasks" : undefined}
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
              label: "Message",
              agentId,
              shared: conversation.shared,
              placeholder: isWorking
                ? `Add something while ${agent?.name ?? "Ask"} works`
                : run.status === "paused"
                  ? "Add a message to continue with"
                  : agent
                    ? conversation.shared
                      ? `Write to ${agent.name}, or use @ for an agent or teammate`
                      : `Write to ${agent.name}`
                    : "Ask a follow-up",
              audience: isPublic ? <Audience isShared={conversation.shared} /> : null,
              model: !choices.data ? null : conversation.model ? (
                <ModelName choices={choices.data} value={conversation.model} />
              ) : (
                <ModelPicker
                  choices={choices.data}
                  value={picked}
                  onOpen={() => void choices.refetch()}
                  onChange={setPicked}
                />
              ),
            }}
            waiting={
              <>
                {agent ? (
                  <ComputerPanel
                    key={conversationId}
                    conversationId={conversationId}
                    agent={agent}
                    working={isWorking}
                  />
                ) : null}
                <WaitingRequests conversation={conversation} />
              </>
            }
            error={
              conversation.model === null &&
              !picked &&
              (run.reason !== "model_removed" || isNoneLeft) ? (
                <Alert>
                  <TriangleAlert />
                  <AlertDescription>
                    {isNoneLeft
                      ? `The model of this thread was removed. ${workspace.owner.name} owns this workspace and can add another one.`
                      : pauseText.model_removed}
                  </AlertDescription>
                </Alert>
              ) : say.error ? (
                <SendFailed error={say.error} />
              ) : stop.error ? (
                <ErrorText>{explain(stop.error)}</ErrorText>
              ) : null
            }
            isPublic={agent?.kind === "public"}
            send={say.mutateAsync}
            stop={stop.mutateAsync}
            resume={
              run.status === "paused"
                ? () => {
                    say.mutate({ text: null, files: [], skills: [] });
                  }
                : undefined
            }
          />
        </ComputerSpace>
      </div>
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

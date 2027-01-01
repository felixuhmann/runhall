import type { Conversation, Task, ThreadModel } from "@company/shared";
import { isUnderWay } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { useReadThread, useSay, useStopRun } from "@/features/chat/api/mutations";
import { useTellOthers } from "@/features/chat/api/news";
import { useConversation } from "@/features/chat/api/stream";
import { Chat } from "@/features/chat/components/chat";
import { Audience } from "@/features/chat/components/composer/audience";
import { ModelOfThread } from "@/features/chat/components/composer/thread-model";
import { CompanyButton, ContinueOnCompany } from "@/features/chat/components/continue-on-company";
import type { Interrupted } from "@/features/chat/components/continue-on-company";
import { SendFailed } from "@/features/chat/components/send-failed";
import { TaskSheet } from "@/features/chat/components/task-sheet";
import { CostWarning, NoModel } from "@/features/chat/components/thread-notices";
import { authorsOf, messagesOf } from "@/features/chat/model/messages";
import { modelOfThread, usesPlan } from "@/features/chat/model/thread-model";
import { awaitedDevice, endingOf, placeholderOf, workIn } from "@/features/chat/model/thread-text";
import { turnsOf } from "@/features/chat/model/turns";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { ComputerPanel } from "@/features/computers/parts/computer-panel";
import { ComputerSpace } from "@/features/computers/parts/computer-space";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { sourcesOf } from "@/features/models/model/sources";
import { WaitingRequests } from "@/features/requests/parts/waiting-requests";
import { ThreadBar } from "@/features/threads/parts/thread-bar";
import { ChatGptPlan } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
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
  const { id: conversationId, agent, run, device } = conversation;
  const [task, setTask] = useState<Task & { from: string }>();
  const [interrupted, setInterrupted] = useState<Interrupted>();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const offered = choices.data && sourcesOf(choices.data, conversation.shared);
  const [picked, setPicked] = useState<ThreadModel | null>(null);
  const { model, mayPick, sources, mayLeaveDevice, isNoneLeft, isGone } = modelOfThread(
    conversation,
    offered,
  );
  const say = useSay(workspace.id, conversationId, mayPick ? picked : null, () => {
    setPicked(null);
  });
  const stop = useStopRun(workspace.id, conversationId, run.id);
  useTellOthers(workspace.id, conversation);
  useReadThread(workspace.id, conversationId);
  const isTask = conversation.events[0]?.kind === "task";
  const turns = turnsOf(conversation);
  const latest = turns.at(-1);
  return (
    <TaskContext value={{ conversation, open: (row, from) => setTask({ ...row, from }) }}>
      <div className="flex h-full min-h-0 flex-col">
        {isTask ? null : <ThreadBar conversationId={conversationId} began={turns[0]?.began} />}
        <ComputerSpace>
          <Chat
            messages={messagesOf(turns)}
            activity={workIn(conversation)}
            waitsFor={awaitedDevice(conversation)}
            ending={endingOf(
              latest,
              conversation.requests.some(({ state }) => state === "open"),
            )}
            authors={authorsOf(conversation, me.user)}
            composer={{
              agentId: agent.id,
              shared: conversation.shared,
              placeholder: placeholderOf(conversation),
              plan: usesPlan(conversation, offered, picked ?? model) ? <ChatGptPlan /> : null,
              audience: isPublic ? <Audience isShared={conversation.shared} /> : null,
              model:
                choices.data && offered && sources ? (
                  <ModelOfThread
                    choices={choices.data}
                    offered={offered}
                    sources={sources}
                    model={model}
                    picked={picked}
                    mayPick={mayPick}
                    isShared={conversation.shared}
                    onOpen={() => void choices.refetch()}
                    onChange={(next) => {
                      setPicked(next);
                      // It was about the one before.
                      if (say.isError) {
                        say.reset();
                      }
                    }}
                  />
                ) : null,
            }}
            waiting={
              <>
                <ComputerPanel
                  key={conversationId}
                  conversationId={conversationId}
                  agent={agent}
                  working={isUnderWay(run.status)}
                />
                <WaitingRequests threadId={conversationId} requests={conversation.requests} />
                <CostWarning run={run} />
              </>
            }
            error={
              isGone && !picked ? (
                <NoModel isCopy={!!latest?.history.length} isNoneLeft={isNoneLeft} />
              ) : (
                <Failed say={say.error} stop={stop.error} />
              )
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
            leave={
              device !== null && mayLeaveDevice ? (
                <CompanyButton
                  onClick={() => {
                    setInterrupted({ runId: run.id, claim: run.claim, device });
                  }}
                />
              ) : null
            }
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
      <TaskSheet
        task={task}
        onClose={() => {
          setTask(undefined);
        }}
      >
        {task?.conversationId ? <TaskThread key={task.id} id={task.conversationId} /> : null}
      </TaskSheet>
    </TaskContext>
  );
}

/** Why the last message, or Stop, did not work. */
function Failed({ say, stop }: { say: Error | null; stop: Error | null }) {
  if (say) {
    return <SendFailed error={say} />;
  }
  return stop ? <ErrorText>{explain(stop)}</ErrorText> : null;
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

import type { Conversation, ThreadModel } from "@company/shared";
import { isUnderWay } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { useSay, useStopRun } from "@/features/chat/api/mutations";
import { Chat } from "@/features/chat/components/chat";
import { Audience } from "@/features/chat/components/composer/audience";
import { ModelOfThread } from "@/features/chat/components/composer/thread-model";
import { CompanyButton } from "@/features/chat/components/continue-on-company";
import type { Interrupted } from "@/features/chat/components/continue-on-company";
import { SendFailed } from "@/features/chat/components/send-failed";
import { CostWarning, NoModel } from "@/features/chat/components/thread-notices";
import { authorsOf, messagesOf } from "@/features/chat/model/messages";
import { modelOfThread, usesPlan } from "@/features/chat/model/thread-model";
import { awaitedDevice, endingOf, placeholderOf, workIn } from "@/features/chat/model/thread-text";
import type { Turn } from "@/features/chat/model/turns";
import { ComputerPanel } from "@/features/computers/parts/computer-panel";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { sourcesOf } from "@/features/models/model/sources";
import { WaitingRequests } from "@/features/requests/parts/waiting-requests";
import { ChatGptPlan } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** The chat of a thread that exists, with the model that it goes on with. */
export function ThreadChat({
  conversation,
  turns,
  isPublic,
  onLeave,
}: {
  conversation: Conversation;
  turns: Array<Turn>;
  /** Whether it is with a public agent, where a thread is shared or only for one person. */
  isPublic: boolean;
  /** Someone wants to go on without the device. */
  onLeave: (interrupted: Interrupted) => void;
}) {
  const { me, workspace } = useShell();
  const { id: conversationId, agent, run, device, shared } = conversation;
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const offered = choices.data && sourcesOf(choices.data, shared);
  const [picked, setPicked] = useState<ThreadModel | null>(null);
  const { model, mayPick, sources, mayLeaveDevice, isNoneLeft, isGone } = modelOfThread(
    conversation,
    offered,
  );
  const say = useSay(workspace.id, conversationId, mayPick ? picked : null, () => {
    setPicked(null);
  });
  const stop = useStopRun(workspace.id, conversationId, run.id);
  const latest = turns.at(-1);
  const goOn = () => {
    say.mutate({ text: null, files: [], skills: [] });
  };
  return (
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
        shared,
        placeholder: placeholderOf(conversation),
        plan: usesPlan(conversation, offered, picked ?? model) ? <ChatGptPlan /> : null,
        audience: isPublic ? <Audience isShared={shared} /> : null,
        model:
          choices.data && offered && sources ? (
            <ModelOfThread
              choices={choices.data}
              offered={offered}
              sources={sources}
              model={model}
              picked={picked}
              mayPick={mayPick}
              isShared={shared}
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
      waiting={<Waiting conversation={conversation} />}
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
      resume={run.status === "paused" ? goOn : undefined}
      needsModel={!model && !picked}
      leave={
        device !== null && mayLeaveDevice ? (
          <CompanyButton
            onClick={() => {
              onLeave({ runId: run.id, claim: run.claim, device });
            }}
          />
        ) : null
      }
    />
  );
}

/** Stands above the message box. */
const Waiting = ({
  conversation: { id, agent, run, requests },
}: {
  conversation: Conversation;
}) => (
  <>
    <ComputerPanel key={id} conversationId={id} agent={agent} working={isUnderWay(run.status)} />
    <WaitingRequests threadId={id} requests={requests} />
    <CostWarning run={run} />
  </>
);

/** Why the last message, or Stop, did not work. */
function Failed({ say, stop }: { say: Error | null; stop: Error | null }) {
  if (say) {
    return <SendFailed error={say} />;
  }
  return stop ? <ErrorText>{explain(stop)}</ErrorText> : null;
}

import type { Agent, ThreadModel } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useAsk } from "@/features/chat/api/mutations";
import { Chat } from "@/features/chat/components/chat";
import { AudiencePicker } from "@/features/chat/components/composer/audience";
import { SendFailed } from "@/features/chat/components/send-failed";
import { NoModelYet } from "@/features/chat/components/thread-notices";
import { conversationPath } from "@/features/chat/model/address";
import { modelOfNewThread } from "@/features/chat/model/thread-model";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { sourcesOf, usesChatGpt, withoutDevices } from "@/features/models/model/sources";
import { ModelPicker } from "@/features/models/parts/model-picker";
import { ChatGptPlan } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";

/** A first message to an agent. Sending it opens the thread. */
export function NewThread({
  agent,
  placeholder,
  welcome,
  below,
}: {
  agent: Agent;
  placeholder: string;
  welcome: ReactNode;
  /** Stands under the message box. */
  below?: ReactNode;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const agentId = agent.id;
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const [picked, setPicked] = useState<ThreadModel | null>(null);
  const isPublic = agent.access.kind === "public";
  const [search] = useSearchParams();
  const [isShared, setIsShared] = useState(search.get("for") !== "me");
  const shared = isPublic && isShared;
  const sources = choices.data && sourcesOf(choices.data, shared);
  const { model, kept } = modelOfNewThread(agent, picked, sources, shared);
  const ask = useAsk(workspace.id, agentId, {
    onAsked: (conversationId) => navigate(conversationPath(workspace.id, agentId, conversationId)),
    onModelRemoved: () => {
      setPicked(null);
    },
  });
  return (
    <Chat
      messages={[]}
      activity={undefined}
      welcome={welcome}
      below={below}
      composer={{
        agentId,
        shared,
        placeholder,
        model: sources ? (
          <ModelPicker
            sources={sources}
            preferred={choices.data.default}
            value={model}
            hint={withoutDevices(choices.data, shared)}
            onOpen={() => void choices.refetch()}
            onChange={(next) => {
              setPicked(next);
              if (ask.isError) {
                ask.reset();
              }
            }}
          />
        ) : null,
        plan: usesChatGpt(sources, model) ? <ChatGptPlan /> : null,
        audience: isPublic ? (
          <AudiencePicker agent={agent.name} isShared={isShared} onChange={setIsShared} />
        ) : null,
      }}
      error={
        !model && sources ? (
          <NoModelYet agent={agent} isPickGone={kept !== null} isAnyOffered={sources.length > 0} />
        ) : (
          ask.error && <SendFailed error={ask.error} />
        )
      }
      isPublic={isPublic}
      send={({ text: question, ...words }) => {
        // The API refuses one that is gone. Without any it would take that of the agent.
        const asked = model ?? kept;
        return ask.mutateAsync({
          ...words,
          agentId,
          shared,
          question,
          ...(asked && { model: asked }),
        });
      }}
    />
  );
}

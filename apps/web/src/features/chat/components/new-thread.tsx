import type { Agent, ThreadModel } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAsk } from "@/features/chat/api/mutations";
import { Chat } from "@/features/chat/components/chat";
import { AudiencePicker } from "@/features/chat/components/composer/audience";
import { conversationPath } from "@/features/chat/model/address";
import { modelChoicesQuery } from "@/features/models/api/queries";
import {
  offeredNow,
  sourcesOf,
  usesChatGpt,
  withoutDevices,
} from "@/features/models/model/sources";
import { ModelPicker } from "@/features/models/parts/model-picker";
import { NoModels } from "@/features/models/parts/no-models";
import { ChatGptPlan } from "@/features/usage/parts/chat-gpt";
import { useShell } from "@/hooks/use-shell";
import { SendFailed } from "./send-failed.tsx";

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
  // One that was picked on a device stays behind when the thread becomes a shared one.
  const kept = shared && picked && "deviceId" in picked ? null : picked;
  const lastPicked = shared ? null : offeredNow(sources, agent.lastPicked);
  const own = agent.yours?.model ?? null;
  // One that is gone since does not become that of the agent by itself, because the workspace pays it.
  const model = kept ? offeredNow(sources, kept) : (lastPicked ?? own);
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
          <Alert>
            <TriangleAlert />
            <AlertDescription className="wrap-anywhere">
              {kept && own ? (
                "The model that you picked is not offered now. Pick one for this thread."
              ) : sources.length > 0 ? (
                `${agent.name} has no model of its own. Pick one for this thread.${agent.canEdit ? " Its settings hold the one for every new thread." : ""}`
              ) : (
                <NoModels />
              )}
            </AlertDescription>
          </Alert>
        ) : ask.error ? (
          <SendFailed error={ask.error} />
        ) : null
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

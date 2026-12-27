import { endpoints } from "@company/shared";
import type { Agent, AskInput, AskModel } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { AudiencePicker } from "@/components/chat/audience";
import { Chat } from "@/components/chat/chat";
import { ModelPicker, offeredBy, startingModel } from "@/components/chat/model-picker";
import { NoModels, SendFailed } from "@/components/chat/send-failed";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { call, codeOf } from "@/lib/api";
import { conversationPath } from "@/lib/ask";
import { agentQuery, conversationQuery, modelChoicesQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

/** A first message to an agent, or to Ask when that is null. Sending it opens the thread. */
export function NewThread({
  agent,
  label,
  placeholder,
  welcome,
  below,
}: {
  agent: Agent | null;
  label: string;
  placeholder: string;
  welcome: ReactNode;
  /** Stands under the message box. */
  below?: ReactNode;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const agentId = agent?.id ?? null;
  // The same for every try, so that sending again asks once.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const [picked, setPicked] = useState<AskModel | null>(null);
  const isPublic = agent?.access.kind === "public";
  const [isShared, setIsShared] = useState(true);
  const shared = isPublic && isShared;
  const model = picked ?? (agent ? (agent.yours?.model ?? null) : startingModel(choices.data));
  const ask = useMutation({
    mutationFn: (input: AskInput) =>
      call(endpoints.ask, { workspaceId: workspace.id, conversationId }, input),
    onSuccess: async (conversation) => {
      client.setQueryData(conversationQuery(workspace.id, conversationId).queryKey, conversation);
      await navigate(conversationPath(workspace.id, agentId, conversationId));
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        setConversationId(crypto.randomUUID());
      }
      if (codeOf(error) === "model_removed") {
        setPicked(null);
        await Promise.all([
          client.invalidateQueries({ queryKey: modelChoicesQuery(workspace.id).queryKey }),
          agentId &&
            client.invalidateQueries({ queryKey: agentQuery(workspace.id, agentId).queryKey }),
        ]);
      }
    },
  });
  return (
    <Chat
      messages={[]}
      activity={undefined}
      welcome={welcome}
      below={below}
      composer={{
        label,
        agentId,
        shared,
        placeholder,
        model: choices.data ? (
          <ModelPicker
            choices={choices.data}
            value={model}
            onOpen={() => void choices.refetch()}
            onChange={setPicked}
          />
        ) : null,
        audience:
          agent && isPublic ? (
            <AudiencePicker agent={agent.name} isShared={isShared} onChange={setIsShared} />
          ) : null,
      }}
      error={
        agent && !model && choices.data ? (
          <Alert>
            <TriangleAlert />
            <AlertDescription className="wrap-anywhere">
              {offeredBy(choices.data).length > 0 ? (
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
      send={({ text: question, ...words }) =>
        ask.mutateAsync({ ...words, agentId, shared, question, ...(model && { model }) })
      }
    />
  );
}

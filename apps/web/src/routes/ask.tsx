import { can, endpoints, isUnderWay } from "@company/shared";
import type { AskInput, AskModel, Conversation } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SquarePen, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { LinkButton } from "@/components/buttons";
import { Chat } from "@/components/chat/chat";
import { ModelName, ModelPicker, offeredBy } from "@/components/chat/model-picker";
import { ErrorText } from "@/components/feedback";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { call, codeOf } from "@/lib/api";
import {
  activityOf,
  askPath,
  conversationPath,
  interruptionOf,
  mergeResponse,
  messagesOf,
  turnsOf,
} from "@/lib/ask";
import { explain, pauseText } from "@/lib/messages";
import { conversationQuery, conversationsQuery, modelChoicesQuery } from "@/lib/queries";
import { useConversation, useSay } from "@/lib/use-conversation";
import { LoadedScreen, useShell } from "@/routes/shell";

export function Ask() {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  // The same for every try, so that sending again asks once.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const [picked, setPicked] = useState<AskModel | null>(null);
  const offered = offeredBy(choices.data);
  const model =
    picked ?? choices.data?.default ?? (offered.length === 1 ? offered[0] : undefined) ?? null;
  const ask = useMutation({
    mutationFn: (input: AskInput) =>
      call(endpoints.ask, { workspaceId: workspace.id, conversationId }, input),
    onSuccess: async (conversation) => {
      client.setQueryData(conversationQuery(workspace.id, conversationId).queryKey, conversation);
      await navigate(conversationPath(workspace.id, conversationId));
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        setConversationId(crypto.randomUUID());
      }
      if (codeOf(error) === "model_removed") {
        setPicked(null);
        await client.invalidateQueries({ queryKey: modelChoicesQuery(workspace.id).queryKey });
      }
    },
  });
  return (
    <Screen title="Ask" workspace={workspace.name} isFilled>
      <Chat
        messages={[]}
        activity={undefined}
        welcome={
          <div className="mb-8 grid gap-2 text-center">
            <h2 className="text-2xl font-medium tracking-tight md:text-3xl">
              What do you want to know?
            </h2>
            <p className="text-sm text-muted-foreground">
              Answers come from the pages you can read. Only you see what you ask.
            </p>
          </div>
        }
        composer={{
          label: "Question",
          placeholder: "Ask about anything in your pages",
          model: choices.data ? (
            <ModelPicker
              choices={choices.data}
              value={model}
              onOpen={() => void choices.refetch()}
              onChange={setPicked}
            />
          ) : null,
        }}
        error={ask.error ? <AskFailed error={ask.error} /> : null}
        send={(question) => ask.mutateAsync({ agentId: null, question, ...(model && { model }) })}
      />
    </Screen>
  );
}

function AskFailed({ error }: { error: Error }) {
  const { workspace } = useShell();
  const choices = useQuery({ ...modelChoicesQuery(workspace.id), enabled: false });
  const code = codeOf(error);
  if (code === "no_model" && choices.data?.endpoints.some(({ models }) => models.length > 0)) {
    return <ErrorText>Pick a model first.</ErrorText>;
  }
  if (code === "no_model") {
    return (
      <ErrorText>
        {can(workspace.role, "models.manage") ? (
          <>
            Ask has no model yet.{" "}
            <Link to={`/w/${workspace.id}/settings/models`}>Choose one in Models</Link>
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
        ? "An earlier try already sent something else. Sending now adds this too."
        : code === "changed_elsewhere"
          ? "Another window already picked a model for this thread. Sending now uses that one."
          : explain(error)}
    </ErrorText>
  );
}

export function ConversationScreen() {
  const { workspace } = useShell();
  const { conversationId = "" } = useParams();
  return (
    <LoadedScreen query={useConversation(workspace.id, conversationId)} workspace={workspace}>
      {(conversation) => <Thread key={conversation.id} conversation={conversation} />}
    </LoadedScreen>
  );
}

function Thread({ conversation }: { conversation: Conversation }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { id: conversationId, run } = conversation;
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const [picked, setPicked] = useState<AskModel | null>(null);
  const say = useSay(workspace.id, conversationId, conversation.model ? null : picked, () => {
    setPicked(null);
  });
  // The list in the sidebar says at once that this one started, paused or ended.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: conversationsQuery(workspace.id).queryKey });
  }, [client, workspace.id, run.id, run.status]);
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
    <Screen
      title="Ask"
      workspace={workspace.name}
      isFilled
      actions={
        <div className="md:hidden">
          <LinkButton icon={SquarePen} to={askPath(workspace.id)} variant="outline" size="sm">
            New question
          </LinkButton>
        </div>
      }
    >
      <Chat
        messages={messagesOf(turns)}
        activity={isWorking ? activityOf(run) : undefined}
        ending={
          interruption ? `${interruption.title}. ${interruption.text}` : "The answer is ready."
        }
        composer={{
          label: "Message",
          placeholder: isWorking
            ? "Add something while Ask works"
            : run.status === "paused"
              ? "Add a message to continue with"
              : "Ask a follow-up",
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
        error={
          conversation.model === null &&
          !picked &&
          (run.reason !== "model_removed" || choices.data?.endpoints.length === 0) ? (
            <Alert>
              <TriangleAlert />
              <AlertDescription>
                {choices.data?.endpoints.length === 0
                  ? `The model of this thread was removed. ${workspace.owner.name} owns this workspace and can add another one.`
                  : pauseText.model_removed}
              </AlertDescription>
            </Alert>
          ) : say.error ? (
            <AskFailed error={say.error} />
          ) : stop.error ? (
            <ErrorText>{explain(stop.error)}</ErrorText>
          ) : null
        }
        send={say.mutateAsync}
        stop={stop.mutateAsync}
        resume={
          run.status === "paused"
            ? () => {
                say.mutate(null);
              }
            : undefined
        }
      />
    </Screen>
  );
}

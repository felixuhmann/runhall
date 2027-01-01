import { api } from "@company/shared";
import type { AskInput, CompanyInput, SayInput, ThreadModel } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { useEffect } from "react";
import { agentQuery } from "@/features/agents/api/queries";
import { markSeen } from "@/features/inbox/api/mark-seen";
import { inboxQuery } from "@/features/inbox/api/queries";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { useRetryId } from "@/hooks/use-retry-id";
import { call, uploadFile } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { commandQuery, conversationQuery } from "./queries.ts";
import { addToThread, showConversation } from "./show.ts";

/**
 * Loads these again after a refusal. Nobody waits for it, because someone can pick another model
 * meanwhile, and then the refusal would be said about that one.
 */
function reload(client: QueryClient, ...queries: Array<{ queryKey: QueryKey }>) {
  for (const { queryKey } of queries) {
    void client.invalidateQueries({ queryKey });
  }
}

/**
 * The first message of a new thread. It counts as under way until `onAsked` is done.
 * `onModelRemoved` runs before what is left to pick loads again.
 */
export function useAsk(
  workspaceId: string,
  agentId: string,
  {
    onAsked,
    onModelRemoved,
  }: { onAsked: (conversationId: string) => void | Promise<void>; onModelRemoved: () => void },
) {
  const client = useQueryClient();
  const { id: conversationId, renewIfTaken } = useRetryId();
  return useMutation({
    mutationFn: (input: AskInput) =>
      call(api.conversations.ask, { param: { workspaceId, conversationId }, json: input }),
    onSuccess: (conversation) => {
      client.setQueryData(conversationQuery(workspaceId, conversationId).queryKey, conversation);
      return onAsked(conversationId);
    },
    onError: (error) => {
      renewIfTaken(error);
      if (codeOf(error) === "model_removed") {
        onModelRemoved();
        reload(client, modelChoicesQuery(workspaceId), agentQuery(workspaceId, agentId));
      }
    },
  });
}

/**
 * Adds to a question that is under way, continues a paused one, or asks the next one. `model` goes
 * along when the thread takes another one. `onTaken` runs once the thread has it, or cannot have it.
 */
export function useSay(
  workspaceId: string,
  conversationId: string,
  model: ThreadModel | null,
  onTaken: () => void,
) {
  const client = useQueryClient();
  const { id, renew, renewIfTaken } = useRetryId();
  return useMutation({
    mutationFn: (words: Pick<SayInput, "text" | "files" | "skills" | "mention">) =>
      call(api.conversations.say, {
        param: { workspaceId, conversationId },
        json: { id, ...words, ...(model && { model }) },
      }),
    onSuccess: (update) => {
      renew();
      showConversation(client, workspaceId, update);
      onTaken();
    },
    onError: (error) => {
      renewIfTaken(error);
      if (["model_removed", "changed_elsewhere"].includes(codeOf(error) ?? "")) {
        onTaken();
        // The thread shows the model it has now, or none, and the picker shows what is left.
        reload(
          client,
          conversationQuery(workspaceId, conversationId),
          modelChoicesQuery(workspaceId),
        );
      }
    },
  });
}

/** Goes on with work of a device on a model that the workspace pays. */
export function useContinueOnCompany(
  workspaceId: string,
  conversationId: string,
  { onContinued, onModelRemoved }: { onContinued: () => void; onModelRemoved: () => void },
) {
  const client = useQueryClient();
  const { id, renewIfTaken } = useRetryId();
  return useMutation({
    mutationFn: (input: Omit<CompanyInput, "id">) =>
      call(api.threads.continueOnCompany, {
        param: { workspaceId, conversationId },
        json: { id, ...input },
      }),
    onSuccess: (update) => {
      showConversation(client, workspaceId, update);
      onContinued();
    },
    onError: (error) => {
      renewIfTaken(error);
      if (codeOf(error) === "model_removed") {
        onModelRemoved();
      }
      reload(client, conversationQuery(workspaceId, conversationId));
      // Also when nobody looks at them any more, because the next new thread offers them at once.
      const { queryKey } = modelChoicesQuery(workspaceId);
      void client.invalidateQueries({ queryKey, refetchType: "all" });
    },
  });
}

export function useStopRun(workspaceId: string, conversationId: string, runId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call(api.runs.stop, { param: { workspaceId, conversationId }, json: { runId } }),
    onSuccess: (stopped) => {
      showConversation(client, workspaceId, stopped);
    },
  });
}

/**
 * Stops or continues a task. Both go through the thread that handed it over, so they work for
 * everyone who can write there, also for those who cannot open the thread of the task.
 */
export function useSteerTask(workspaceId: string, conversationId: string, taskId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: "stop" | "continue") =>
      call(api.tasks[action], { param: { workspaceId, conversationId, taskId } }),
    onSuccess: (update) => {
      showConversation(client, workspaceId, update);
    },
  });
}

export function useStopCommand(workspaceId: string, conversationId: string, commandId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call(api.commands.stop, { param: { workspaceId, conversationId, commandId } }),
    onSuccess: (command) => {
      client.setQueryData(commandQuery(workspaceId, conversationId, commandId).queryKey, command);
    },
  });
}

/** Takes back what the agent learned or changed about itself at `position` of the thread. */
export function useUndoLesson(workspaceId: string, conversationId: string, position: number) {
  const client = useQueryClient();
  return useChange(workspaceId, async () => {
    const undone = await call(api.learning.undoLesson, {
      param: { workspaceId, conversationId, position: String(position) },
    });
    addToThread(client, workspaceId, undone);
  });
}

/** Whoever looks at a thread has seen what happened in it, so it is no news in their inbox. */
export function useReadThread(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  const { data: through } = useQuery({
    ...inboxQuery(workspaceId),
    select: ({ news }) => news.find(({ thread }) => thread.id === conversationId)?.items[0]?.at,
  });
  useEffect(() => {
    if (!through) {
      return;
    }
    const read = async () => {
      if (document.visibilityState === "visible") {
        markSeen(client, workspaceId, conversationId, through);
        // The inbox can know of something that is not on this screen yet.
        const { queryKey } = conversationQuery(workspaceId, conversationId);
        await client.refetchQueries({ queryKey }, { throwOnError: true });
        await call(api.threads.markRead, {
          param: { workspaceId, conversationId },
          json: { through },
        });
        await client.invalidateQueries({ queryKey: inboxQuery(workspaceId).queryKey });
      }
    };
    const look = () => {
      // If this fails, the next load of the inbox brings the news back, and this runs again.
      read().catch(() => {
        markSeen(client, workspaceId, conversationId, "");
      });
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
    };
  }, [client, workspaceId, conversationId, through]);
}

/** A file of a message that is not sent yet. With the same ID again it is not stored twice. */
export const sendFile = (
  workspaceId: string,
  fileId: string,
  file: File,
  onProgress: (part: number) => void,
  signal: AbortSignal,
) => uploadFile({ workspaceId, fileId }, file, onProgress, signal);

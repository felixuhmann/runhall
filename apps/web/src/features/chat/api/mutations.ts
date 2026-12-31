import { api } from "@company/shared";
import type { AskInput, CompanyInput, Conversation, SayInput, ThreadModel } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { agentQuery } from "@/features/agents/api/queries";
import { mergeResponse } from "@/features/chat/model/conversations";
import { markSeen } from "@/features/inbox/api/mark-seen";
import { inboxQuery } from "@/features/inbox/api/queries";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { call, uploadFile } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { addToThread, commandQuery, conversationQuery } from "./queries.ts";

/** Shows the answer to a change in its thread, also when the app has forgotten that meanwhile. */
function show(client: QueryClient, workspaceId: string, update: Conversation) {
  client.setQueryData(conversationQuery(workspaceId, update.id).queryKey, (saved) =>
    mergeResponse(saved, update),
  );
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
  // The same for every try, so that sending again asks once.
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: (input: AskInput) =>
      call(api.conversations.ask, { param: { workspaceId, conversationId }, json: input }),
    onSuccess: (conversation) => {
      client.setQueryData(conversationQuery(workspaceId, conversationId).queryKey, conversation);
      return onAsked(conversationId);
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        setConversationId(crypto.randomUUID());
      }
      if (codeOf(error) === "model_removed") {
        onModelRemoved();
        await Promise.all([
          client.invalidateQueries({ queryKey: modelChoicesQuery(workspaceId).queryKey }),
          client.invalidateQueries({ queryKey: agentQuery(workspaceId, agentId).queryKey }),
        ]);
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
  // The same for every try, so that sending again says it once.
  const [id, setId] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: (words: Pick<SayInput, "text" | "files" | "skills" | "mention">) =>
      call(api.conversations.say, {
        param: { workspaceId, conversationId },
        json: { id, ...words, ...(model && { model }) },
      }),
    onSuccess: (update) => {
      setId(crypto.randomUUID());
      show(client, workspaceId, update);
      onTaken();
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        setId(crypto.randomUUID());
      }
      if (["model_removed", "changed_elsewhere"].includes(codeOf(error) ?? "")) {
        onTaken();
        // The thread shows the model it has now, or none, and the picker shows what is left.
        await Promise.all(
          [conversationQuery(workspaceId, conversationId), modelChoicesQuery(workspaceId)].map(
            ({ queryKey }) => client.invalidateQueries({ queryKey }),
          ),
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
  // The same for every try, so that trying again does it once.
  const [id, setId] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: (input: Omit<CompanyInput, "id">) =>
      call(api.threads.continueOnCompany, {
        param: { workspaceId, conversationId },
        json: { id, ...input },
      }),
    onSuccess: (update) => {
      show(client, workspaceId, update);
      onContinued();
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        setId(crypto.randomUUID());
      }
      if (codeOf(error) === "model_removed") {
        onModelRemoved();
      }
      await Promise.all([
        client.invalidateQueries({
          queryKey: conversationQuery(workspaceId, conversationId).queryKey,
        }),
        // Also when nobody looks at them any more, because the next new thread offers them at once.
        client.invalidateQueries({
          queryKey: modelChoicesQuery(workspaceId).queryKey,
          refetchType: "all",
        }),
      ]);
    },
  });
}

export function useStopRun(workspaceId: string, conversationId: string, runId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call(api.runs.stop, { param: { workspaceId, conversationId }, json: { runId } }),
    onSuccess: (stopped) => {
      show(client, workspaceId, stopped);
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
      show(client, workspaceId, update);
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

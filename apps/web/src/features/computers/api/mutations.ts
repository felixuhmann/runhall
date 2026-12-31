import { api } from "@company/shared";
import type { Computer, Desktop } from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useOneAtATime } from "@/hooks/use-one-at-a-time";
import { call } from "@/lib/api/call";
import { computerQuery, desktopQuery, recordingsQuery } from "./queries.ts";

const showComputer = (
  client: QueryClient,
  workspaceId: string,
  agentId: string,
  computer: Computer,
) => {
  client.setQueryData(computerQuery(workspaceId, agentId).queryKey, computer);
};

export function useWakeComputer(workspaceId: string, agentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(api.computers.wake, { param: { workspaceId, agentId } }),
    onSuccess: (computer) => {
      showComputer(client, workspaceId, agentId, computer);
    },
  });
}

/** Starts again with an empty home folder. */
export function useResetComputer(workspaceId: string, agentId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(api.computers.reset, { param: { workspaceId, agentId } }),
    onSuccess: (computer) => {
      showComputer(client, workspaceId, agentId, computer);
    },
  });
}

async function showDesktop(
  client: QueryClient,
  workspaceId: string,
  conversationId: string,
  desktop: Desktop,
) {
  const { queryKey } = desktopQuery(workspaceId, conversationId);
  await client.cancelQueries({ queryKey });
  client.setQueryData(queryKey, desktop);
}

/** Takes the computer over from the agent, or hands it back. */
export function useSetDriver(
  workspaceId: string,
  conversationId: string,
  onShown: (desktop: Desktop) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: "takeOver" | "handBack") =>
      call(api.desktops[action], { param: { workspaceId, conversationId } }),
    onSuccess: async (desktop) => {
      await showDesktop(client, workspaceId, conversationId, desktop);
      onShown(desktop);
    },
  });
}

/** The recording can be over, or gone, for another reason than the person thinks. */
const reloadDesktop = (client: QueryClient, workspaceId: string, conversationId: string) =>
  client.invalidateQueries({ queryKey: desktopQuery(workspaceId, conversationId).queryKey });

/** Asks who has control now. It stays the same function, so an effect can depend on it. */
export function useReloadDesktop(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  return useCallback(
    () => reloadDesktop(client, workspaceId, conversationId),
    [client, workspaceId, conversationId],
  );
}

export function useStartRecording(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  return useOneAtATime(
    useMutation({
      mutationFn: () =>
        call(api.recordings.start, {
          param: { workspaceId, conversationId, recordingId: crypto.randomUUID() },
        }),
      onSuccess: (desktop) => showDesktop(client, workspaceId, conversationId, desktop),
      onError: () => reloadDesktop(client, workspaceId, conversationId),
    }),
  );
}

export function useCancelRecording(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (recordingId: string) =>
      call(api.recordings.cancel, { param: { workspaceId, conversationId, recordingId } }),
    onSuccess: (desktop) => showDesktop(client, workspaceId, conversationId, desktop),
    onError: () => reloadDesktop(client, workspaceId, conversationId),
  });
}

/** Makes a draft of the recording. It counts as under way until `onFinished` is done. */
export function useFinishRecording(
  workspaceId: string,
  conversationId: string,
  onFinished: (draft: { id: string }) => void | Promise<void>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (recordingId: string) =>
      call(api.recordings.finish, { param: { workspaceId, conversationId, recordingId } }),
    onSuccess: (saved) => {
      void client.invalidateQueries(recordingsQuery(workspaceId, conversationId));
      return onFinished(saved);
    },
    onError: () => reloadDesktop(client, workspaceId, conversationId),
  });
}

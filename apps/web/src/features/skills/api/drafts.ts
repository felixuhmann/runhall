import { api } from "@company/shared";
import type { Recording, SaveDraftInput, Skill } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";
import { recordingQuery } from "./queries.ts";

/** Shows what the server says the draft is after a change. */
function useDraftChange<Input>(
  workspaceId: string,
  recordingId: string,
  send: (input: Input) => Promise<Recording>,
) {
  const client = useQueryClient();
  return useChange(workspaceId, async (input: Input) => {
    const { queryKey } = recordingQuery(workspaceId, recordingId);
    const changed = await send(input);
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, changed);
    return changed;
  });
}

export const useRetryDraft = (workspaceId: string, recordingId: string) =>
  useDraftChange(workspaceId, recordingId, () =>
    call(api.recordings.retryDraft, { param: { workspaceId, recordingId } }),
  );

export const useAnswerDraft = (workspaceId: string, recordingId: string) =>
  useDraftChange(workspaceId, recordingId, (input: { answer: string }) =>
    call(api.recordings.answerDraft, { param: { workspaceId, recordingId }, json: input }),
  );

/** Makes a skill of the draft. The draft is gone then, so `onSaved` runs before everything loads again. */
export const useSaveDraft = (
  workspaceId: string,
  recordingId: string,
  onSaved: (skill: Skill) => Promise<void>,
) =>
  useChange(workspaceId, async (input: SaveDraftInput) => {
    await onSaved(
      await call(api.recordings.saveDraft, { param: { workspaceId, recordingId }, json: input }),
    );
  });

/** `onDiscarded` runs before everything loads again, because the recording is gone. */
export const useDiscardRecording = (
  workspaceId: string,
  recordingId: string,
  onDiscarded: () => Promise<void>,
) =>
  useChange(workspaceId, async () => {
    await call(api.recordings.discard, { param: { workspaceId, recordingId } });
    await onDiscarded();
  });

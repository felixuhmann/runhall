import { endpoints } from "@company/shared";
import type {
  Agent,
  CreateAgentInput,
  SaveAgentInput,
  SaveNoteInput,
  SetAgentRolesInput,
  ToolRule,
  setToolsInput,
} from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { z } from "zod";
import { call } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { agentQuery, agentToolsQuery, noteQuery } from "./queries.ts";

/** Loads the newest one after a refusal, because the next Save goes on top of it. */
async function reloadChanged(
  client: QueryClient,
  error: unknown,
  { queryKey }: { queryKey: QueryKey },
) {
  if (codeOf(error) === "changed_elsewhere") {
    await client.refetchQueries({ queryKey });
  }
}

export const useCreateAgent = (workspaceId: string, agentId: string) =>
  useChange(workspaceId, (input: CreateAgentInput) =>
    call(endpoints.createAgent, { workspaceId, agentId }, input),
  );

/** `onSaved` runs once the answer is in the cache, before everything loads again. */
export function useSaveAgent(
  workspaceId: string,
  agentId: string,
  onSaved: (saved: Agent, input: SaveAgentInput) => void,
) {
  const client = useQueryClient();
  const query = agentQuery(workspaceId, agentId);
  return useChange(workspaceId, async (input: SaveAgentInput) => {
    try {
      const saved = await sendAndShow(client, query, () =>
        call(endpoints.saveAgent, { workspaceId, agentId }, input),
      );
      onSaved(saved, input);
      return saved;
    } catch (error) {
      await reloadChanged(client, error, query);
      throw error;
    }
  });
}

/** `onSaved` runs once the answer is in the cache, before everything loads again. */
export function useSetAgentTools(workspaceId: string, agentId: string, onSaved: () => void) {
  const client = useQueryClient();
  return useChange(workspaceId, async (input: z.infer<typeof setToolsInput>) => {
    await sendAndShow(client, agentQuery(workspaceId, agentId), () =>
      call(endpoints.setAgentTools, { workspaceId, agentId }, input),
    );
    onSaved();
  });
}

/** `onSaved` runs once the answer is in the cache, before everything loads again. */
export function useSetAgentRoles(
  workspaceId: string,
  agentId: string,
  input: SetAgentRolesInput,
  onSaved: () => void,
) {
  const client = useQueryClient();
  const query = agentQuery(workspaceId, agentId);
  return useChange(workspaceId, async () => {
    try {
      const changed = await call(endpoints.setAgentRoles, { workspaceId, agentId }, input);
      client.setQueryData(query.queryKey, changed);
      onSaved();
      return changed;
    } catch (error) {
      await reloadChanged(client, error, query);
      throw error;
    }
  });
}

/** `base` is the rule that is on screen. */
export function useSetAgentTool(
  workspaceId: string,
  agentId: string,
  tool: string,
  base: ToolRule,
) {
  const client = useQueryClient();
  const query = agentToolsQuery(workspaceId, agentId);
  return useChange(workspaceId, async (rule: ToolRule) => {
    try {
      const saved = await call(
        endpoints.setAgentTool,
        { workspaceId, agentId, tool },
        { rule, base },
      );
      client.setQueryData(query.queryKey, saved);
    } catch (error) {
      // What explains the refusal names the rule as it is now.
      await reloadChanged(client, error, query);
      throw error;
    }
  });
}

export const useSetLearns = (workspaceId: string, agentId: string) =>
  useChange(workspaceId, (learns: boolean) =>
    call(endpoints.setLearns, { workspaceId, agentId }, { learns }),
  );

export const useDeleteAgent = (workspaceId: string, agentId: string) =>
  useChange(workspaceId, () => call(endpoints.deleteAgent, { workspaceId, agentId }, null));

export const useShareAgent = (workspaceId: string, agentId: string) =>
  useChange(workspaceId, (userIds: Array<string>) =>
    call(endpoints.shareAgent, { workspaceId, agentId }, { userIds }),
  );

export const useStopSharing = (workspaceId: string, agentId: string, userId: string) =>
  useChange(workspaceId, () =>
    call(endpoints.stopSharingAgent, { workspaceId, agentId, userId }, null),
  );

/** Takes the version that a teammate shared last. */
export const useUpdateAgent = (workspaceId: string, agentId: string, version: number) =>
  useChange(workspaceId, () => call(endpoints.updateAgent, { workspaceId, agentId }, { version }));

/** Makes a version like an older one. `base` is the one that is on screen as the newest. */
export const useRestoreAgent = (
  workspaceId: string,
  agentId: string,
  number: number,
  base: number,
) =>
  useChange(workspaceId, () =>
    call(endpoints.restoreAgent, { workspaceId, agentId, number: String(number) }, { base }),
  );

async function saveNote(
  client: QueryClient,
  workspaceId: string,
  agentId: string,
  input: SaveNoteInput,
) {
  const { queryKey } = noteQuery(workspaceId, agentId);
  try {
    const saved = await call(endpoints.saveNote, { workspaceId, agentId }, input);
    client.setQueryData(queryKey, saved);
    return saved;
  } catch (error) {
    await reloadChanged(client, error, { queryKey });
    throw error;
  }
}

export function useSaveNote(workspaceId: string, agentId: string) {
  const client = useQueryClient();
  return useChange(workspaceId, (input: SaveNoteInput) =>
    saveNote(client, workspaceId, agentId, input),
  );
}

export function useClearNote(workspaceId: string, agentId: string, baseRevision: number) {
  const client = useQueryClient();
  return useChange(workspaceId, () =>
    saveNote(client, workspaceId, agentId, { text: "", baseRevision }),
  );
}

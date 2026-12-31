import { api } from "@company/shared";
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
    call(api.agents.create, { param: { workspaceId, agentId }, json: input }),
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
        call(api.agents.save, { param: { workspaceId, agentId }, json: input }),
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
      call(api.toolServers.setToolsOfAgent, { param: { workspaceId, agentId }, json: input }),
    );
    onSaved();
  });
}

/**
 * `onSaved` runs once the answer is in the cache, before everything loads again. Whoever took away
 * their own right to edit no longer sees the form after that.
 */
export function useSetAgentRoles(
  workspaceId: string,
  agentId: string,
  input: SetAgentRolesInput,
  onSaved: (changed: Agent) => void,
) {
  const client = useQueryClient();
  const query = agentQuery(workspaceId, agentId);
  return useChange(workspaceId, async () => {
    try {
      const changed = await call(api.agents.setRoles, {
        param: { workspaceId, agentId },
        json: input,
      });
      client.setQueryData(query.queryKey, changed);
      onSaved(changed);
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
      const saved = await call(api.agentTools.set, {
        param: { workspaceId, agentId, tool },
        json: { rule, base },
      });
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
    call(api.learning.setLearns, { param: { workspaceId, agentId }, json: { learns } }),
  );

export const useDeleteAgent = (workspaceId: string, agentId: string) =>
  useChange(workspaceId, () => call(api.agents.delete, { param: { workspaceId, agentId } }));

export const useShareAgent = (workspaceId: string, agentId: string) =>
  useChange(workspaceId, (userIds: Array<string>) =>
    call(api.agents.share, { param: { workspaceId, agentId }, json: { userIds } }),
  );

export const useStopSharing = (workspaceId: string, agentId: string, userId: string) =>
  useChange(workspaceId, () =>
    call(api.agents.stopSharing, { param: { workspaceId, agentId, userId } }),
  );

/** Takes the version that a teammate shared last. */
export const useUpdateAgent = (workspaceId: string, agentId: string, version: number) =>
  useChange(workspaceId, () =>
    call(api.agents.update, { param: { workspaceId, agentId }, json: { version } }),
  );

/** Makes a version like an older one. `base` is the one that is on screen as the newest. */
export const useRestoreAgent = (
  workspaceId: string,
  agentId: string,
  number: number,
  base: number,
) =>
  useChange(workspaceId, () =>
    call(api.agents.restore, {
      param: { workspaceId, agentId, number: String(number) },
      json: { base },
    }),
  );

async function saveNote(
  client: QueryClient,
  workspaceId: string,
  agentId: string,
  input: SaveNoteInput,
) {
  const { queryKey } = noteQuery(workspaceId, agentId);
  try {
    const saved = await call(api.agents.saveNote, { param: { workspaceId, agentId }, json: input });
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

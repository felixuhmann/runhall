import type { Conversation } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { agentQuery, agentsQuery } from "@/features/agents/api/queries";
import { skillsQuery } from "@/features/skills/api/queries";
import { threadsKey } from "@/features/threads/api/queries";

/** What happens in an open thread shows elsewhere too, and loads again there. */
export function useTellOthers(workspaceId: string, { run, tasks, requests, ...it }: Conversation) {
  const client = useQueryClient();
  const agentId = it.agent.id;
  const hasTasks = tasks.some(({ open }) => open);
  const isWaiting = requests.some(({ state }) => state === "open");
  // The sidebar and the line above the thread say at once that it started, paused, waits or ended.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: threadsKey(workspaceId) });
  }, [client, workspaceId, run.id, run.status, hasTasks, isWaiting]);
  const lessons = it.events.filter(({ kind }) => kind === "learned" || kind === "undone").length;
  // A skill it just learned can be started with /, and its new name stands everywhere.
  useEffect(() => {
    if (lessons > 0) {
      for (const { queryKey } of [
        skillsQuery(workspaceId),
        agentsQuery(workspaceId),
        agentQuery(workspaceId, agentId),
      ]) {
        void client.invalidateQueries({ queryKey });
      }
    }
  }, [client, workspaceId, agentId, lessons]);
}

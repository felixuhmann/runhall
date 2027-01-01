import type { RoutineSuggestion } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { agentsQuery } from "@/features/agents/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Which agent does a new routine, and for whom. */
export function useRoutineAgent(suggestion: RoutineSuggestion | undefined) {
  const { workspace } = useShell();
  const [picked, setPicked] = useState(suggestion?.agent.id ?? null);
  const [isForAll, setIsForAll] = useState(suggestion?.content.isShared ?? false);
  const { data } = useQuery(agentsQuery(workspace.id));
  const agents = (data ?? []).filter(({ canUse }) => canUse);
  const only = agents.length === 1 ? agents[0]?.id : undefined;
  const agent = agents.find(({ id }) => id === (picked ?? only));
  const agentId = agent?.id ?? null;
  const isPublic = agent?.access.kind === "public";
  const isShared = isPublic && isForAll;
  return {
    agents,
    agent,
    agentId,
    isPublic,
    isShared,
    /** Whether someone chose one that they can no longer use. */
    isGone: picked !== null && agentId === null,
    pick: setPicked,
    /** Stays with the agent that stands there, also when it is the only one and nobody chose it. */
    keep: () => {
      setPicked(picked ?? agentId);
    },
    share: (next: boolean) => {
      setIsForAll(next);
      setPicked(agentId);
    },
  };
}
export type RoutineAgent = ReturnType<typeof useRoutineAgent>;

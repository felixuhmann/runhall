import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { agentsQuery } from "@/features/agents/api/queries";
import { mentionables } from "@/features/comments/model/comments";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Whom a comment can name. `data` is absent until everyone is known, because names can be equal. */
export function useMentionables() {
  const { workspace } = useShell();
  const people = useQuery(peopleQuery(workspace.id));
  const agents = useQuery(agentsQuery(workspace.id));
  const members = people.data?.members;
  return {
    data: useMemo(
      () => members && agents.data && mentionables(members, agents.data),
      [members, agents.data],
    ),
    error: people.error ?? agents.error,
    refetch: () => Promise.all([people.refetch(), agents.refetch()]),
  };
}

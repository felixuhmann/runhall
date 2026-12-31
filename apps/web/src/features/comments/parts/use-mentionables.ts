import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useShell } from "@/hooks/use-shell";
import { mentionables } from "@/features/comments/model/comments";
import { agentsQuery, peopleQuery } from "@/lib/queries";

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

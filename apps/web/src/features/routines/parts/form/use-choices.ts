import { useQuery } from "@tanstack/react-query";
import { mentionsQuery } from "@/features/chat/api/queries";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { devicesOf } from "@/features/models/model/sources";
import { watchableQuery } from "@/features/routines/api/queries";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";

export type Choices = ReturnType<typeof useChoices>;

/**
 * Who can hear of a routine of this agent, on which computers of this person it can run, and with which
 * tools Runhall can look for it.
 */
export function useChoices(agentId: string | null) {
  const { workspace } = useShell();
  const mentions = useQuery({
    ...mentionsQuery(workspace.id, agentId ?? "", true),
    enabled: agentId !== null,
  });
  const models = useQuery(modelChoicesQuery(workspace.id));
  const watchable = useQuery({
    ...watchableQuery(workspace.id, agentId ?? ""),
    enabled: agentId !== null,
  });
  const everyone = useQuery(peopleQuery(workspace.id));
  return {
    arePeopleKnown: mentions.data !== undefined,
    /** Of all in the workspace, also of those who cannot use this agent. */
    names: new Map((everyone.data?.members ?? []).map(({ userId, name }) => [userId, name])),
    people: (mentions.data ?? []).flatMap((it) =>
      it.kind === "person" ? [{ userId: it.id, name: it.name, email: it.email }] : [],
    ),
    /** Undefined until they are known. */
    tools: watchable.data,
    toolsError: watchable.error,
    computers: models.data ? devicesOf(models.data) : [],
    /** What to load again when nobody can say which computers there are. */
    failedComputers: models.isError && !models.data ? models : null,
    /** The same for the people who can use this agent. */
    failedPeople: mentions.isError && !mentions.data ? mentions : null,
  };
}

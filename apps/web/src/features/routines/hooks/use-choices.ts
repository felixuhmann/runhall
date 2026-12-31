import { useQuery } from "@tanstack/react-query";
import { mentionsQuery } from "@/features/chat/api/queries";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { devicesOf } from "@/features/models/model/sources";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";

export type Choices = ReturnType<typeof useChoices>;

/** Who can hear of a routine of this agent, and on which computers of this person it can run. */
export function useChoices(agentId: string | null) {
  const { workspace } = useShell();
  const mentions = useQuery({
    ...mentionsQuery(workspace.id, agentId ?? "", true),
    enabled: agentId !== null,
  });
  const models = useQuery(modelChoicesQuery(workspace.id));
  const everyone = useQuery(peopleQuery(workspace.id));
  return {
    arePeopleKnown: mentions.data !== undefined,
    /** Of all in the workspace, also of those who cannot use this agent. */
    names: new Map((everyone.data?.members ?? []).map(({ userId, name }) => [userId, name])),
    people: (mentions.data ?? []).flatMap((it) =>
      it.kind === "person" ? [{ userId: it.id, name: it.name, email: it.email }] : [],
    ),
    computers: models.data ? devicesOf(models.data) : [],
  };
}

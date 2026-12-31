import { useQuery } from "@tanstack/react-query";
import { mentionsQuery } from "@/features/chat/api/queries";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { devicesOf } from "@/features/models/model/sources";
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
  return {
    people: (mentions.data ?? []).flatMap((it) =>
      it.kind === "person" ? [{ userId: it.id, name: it.name, email: it.email }] : [],
    ),
    computers: models.data ? devicesOf(models.data) : [],
  };
}

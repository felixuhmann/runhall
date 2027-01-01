import type { SkillSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { skillsQuery, useLatestSkills } from "@/features/skills/api/queries";

/**
 * Those that a message can start: the agent's own, then the person's, then the team's. A public agent
 * uses none of the person's. `latest` asks the server, because sending must not rely
 * on a list that is late or old.
 */
export function useStartable(workspaceId: string, agentId: string, isPublic: boolean) {
  const { data = [], isPending } = useQuery(skillsQuery(workspaceId));
  const askAgain = useLatestSkills(workspaceId);
  const usable = (skills: Array<SkillSummary>) =>
    skills
      .filter(
        ({ isArchived, isMine, owner }) =>
          !isArchived && !(isMine && isPublic) && (!owner || owner.id === agentId),
      )
      .toSorted((one, other) => rankOf(one) - rankOf(other));
  return {
    skills: usable(data),
    isPending,
    latest: async () => usable(await askAgain()),
  };
}

function rankOf({ isMine, owner }: SkillSummary) {
  if (owner) {
    return 0;
  }
  return isMine ? 1 : 2;
}

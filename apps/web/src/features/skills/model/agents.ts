import type { AgentSummary, SkillSummary } from "@company/shared";

/** Those that have the skill, and those this person can give it to. */
export const agentsFor = (
  skill: Pick<SkillSummary, "agents" | "isMine" | "owner">,
  agents: Array<AgentSummary>,
) =>
  agents.filter(
    ({ id, canEdit, canUse }) =>
      skill.agents.some((agent) => agent.id === id) ||
      // A skill of one person works only in their own threads.
      (canEdit && !skill.owner && (canUse || !skill.isMine)),
  );

type SwitchedSkill = Pick<
  SkillSummary,
  "agents" | "canEdit" | "forAll" | "isArchived" | "isMine" | "maker" | "owner"
>;
type SwitchedAgent = Pick<AgentSummary, "access" | "canEdit" | "id">;

/** Whether an agent has a skill, whether someone can change that, and why it is so. */
export function switchOf(skill: SwitchedSkill, agent: SwitchedAgent) {
  const isOn = skill.agents.some(({ id }) => id === agent.id);
  const isMaker = skill.maker === agent.id;
  const isRefused = skill.isMine && agent.access.kind === "public";
  return {
    isOn,
    isLocked:
      isMaker ||
      skill.owner?.id === agent.id ||
      !agent.canEdit ||
      (!isOn && (isRefused || skill.isArchived)),
    /** Whether it works with the skill, so that it needs the accounts of it. */
    isUsed: !skill.isArchived && !isRefused && (isOn || skill.forAll || isMaker),
    note: noteOf(skill, agent, isOn),
  };
}

function noteOf(skill: SwitchedSkill, agent: SwitchedAgent, isOn: boolean): string {
  const isPublic = agent.access.kind === "public";
  const toTakeAway = skill.canEdit ? " Archive the skill to take it away." : "";
  if (skill.isMine && isPublic) {
    return "A public agent uses no skill that is only yours.";
  }
  if (skill.maker === agent.id) {
    return "Learned it, so it always has it." + toTakeAway;
  }
  if (skill.owner?.id === agent.id) {
    return "It is only for this agent, so it always has it." + toTakeAway;
  }
  if (!agent.canEdit) {
    return "You cannot change this agent.";
  }
  if (skill.forAll && !isOn) {
    return "Has it, because every agent does.";
  }
  return isPublic ? "Public" : "Private";
}

const counted = (count: number) => (count === 1 ? "1 agent" : `${count} agents`);

/** Who has a skill, in the list of all. Null when nobody has it. */
export function describeUse({
  owner,
  maker,
  forAll,
  agents,
}: Pick<SkillSummary, "agents" | "forAll" | "maker" | "owner">): string | null {
  if (owner) {
    return `Only for ${owner.name}${maker === owner.id ? ", which learned it" : ""}`;
  }
  if (forAll) {
    return "Every agent";
  }
  return agents.length > 0 ? counted(agents.length) : null;
}

/** What someone reads before they archive a skill. */
export function describeArchiving({
  forAll,
  agents,
}: Pick<SkillSummary, "agents" | "forAll">): string {
  const after =
    "No new message can use it. Bring it back at any time, and it is switched on where it was.";
  if (forAll) {
    return "Every agent has it switched on. " + after;
  }
  if (agents.length === 0) {
    return after;
  }
  return `${counted(agents.length)} ${agents.length === 1 ? "has" : "have"} it switched on. ${after}`;
}

/** Who can work with a skill, above the list of agents. */
export function describeAgents({ canEdit, isMine, maker, owner }: SwitchedSkill): string {
  if (owner) {
    const others =
      maker === owner.id
        ? `${owner.name} learned this, and no other agent works with it.`
        : "No other agent works with it.";
    return others + (canEdit ? " Make it a team skill to switch it on for others." : "");
  }
  return isMine
    ? "An agent with this skill switched on knows it in your own threads. Threads of others go on without it."
    : "An agent with this skill switched on knows it from the start and loads it when a task needs it. Any other agent can still find it by searching, and people can start it with /.";
}

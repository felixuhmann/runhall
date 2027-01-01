import { agentInput } from "@company/shared";
import type { Agent, AgentInput, PickedModel, SkillSummary } from "@company/shared";

/** What someone edits. */
export const inputOf = ({
  name,
  face,
  newest: { instructions, model, skillIds },
}: Agent): AgentInput => ({
  name,
  face,
  instructions,
  model,
  skillIds,
});

/** The words in it, as text to copy. */
export const writtenIn = ({ name, instructions }: Pick<AgentInput, "name" | "instructions">) =>
  `${name}\n\n${instructions}`;

export const baseOf = ({ name, face, newest }: Agent) => ({ version: newest.number, name, face });

export const isSameModel = (one: PickedModel | null, other: PickedModel | null) =>
  one?.connectionId === other?.connectionId && one?.model === other?.model;

type AgentWork = Pick<AgentInput, "instructions" | "model" | "skillIds">;

/** Whether two versions make an agent work the same way. The order of skills says nothing. */
export const isSameWork = (one: AgentWork, other: AgentWork) =>
  one.instructions === other.instructions &&
  isSameModel(one.model, other.model) &&
  isSameSkills(one.skillIds, other.skillIds);

export const isSameSkills = (one: Array<string>, other: Array<string>) =>
  one.length === other.length && one.every((id) => other.includes(id));

export const isSameInput = (one: AgentInput, other: AgentInput) =>
  one.name === other.name && one.face === other.face && isSameWork(one, other);

/** What is wrong, with the name of each field. */
export const problemsOf = (input: AgentInput) =>
  (agentInput.safeParse(input).error?.issues ?? []).map(({ path, message }) => ({
    field: String(path[0]),
    message,
  }));

/** Those that a public agent can have. It works for everyone, so none that one person or agent has. */
export const skillsForAll = (
  skillIds: Array<string>,
  known: Array<Pick<SkillSummary, "id" | "isMine" | "owner">>,
) =>
  skillIds.filter((id) => known.some((skill) => skill.id === id && !skill.isMine && !skill.owner));

/** One name on each line. `known` is undefined as long as nobody could load the skills. */
export function nameSkills(
  skillIds: Array<string>,
  known: Array<Pick<SkillSummary, "id" | "name">> | undefined,
): string {
  if (skillIds.length === 0) {
    return "No skills";
  }
  if (!known) {
    return skillIds.length === 1 ? "1 skill" : `${skillIds.length} skills`;
  }
  return skillIds
    .map((id) => known.find((skill) => skill.id === id)?.name ?? "A skill that only its owner sees")
    .toSorted()
    .join("\n");
}

/** When a change of an agent counts, once it is saved. */
export function describeSaved(
  { access, newest, shares }: Pick<Agent, "access" | "newest" | "shares">,
  before: Agent["newest"],
): string {
  if (newest.number === before.number) {
    return "Changes saved.";
  }
  if (access.kind === "public") {
    return "Changes saved. Every new message to it uses them.";
  }
  return shares.length > 0
    ? "Changes saved. Teammates get them when they choose Update."
    : "Changes saved.";
}

/** What someone reads before they delete an agent. */
export function describeDeletion({ access, shares }: Pick<Agent, "access" | "shares">): string {
  return `Its instructions, its versions and every thread with it are deleted${threadsOfOthers(access, shares.length)}. So are the skills, plugins and MCP servers that only it has, with their accounts. What it is doing now stops. Nobody can undo this.`;
}

function threadsOfOthers(access: Agent["access"], others: number) {
  if (access.kind === "public") {
    return ", also the threads of everyone else who uses it";
  }
  if (others === 0) {
    return "";
  }
  return `, also those of the ${others === 1 ? "teammate" : `${others} teammates`} who can use it`;
}

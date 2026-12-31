import { agentInput } from "@company/shared";
import type { Agent, AgentInput, AgentRoles, PickedModel, ReadRole } from "@company/shared";
import { formatNames } from "@/lib/format/names";

export const agentsPath = (workspaceId: string) => `/w/${workspaceId}/agents`;

export const agentPath = (workspaceId: string, agentId: string) =>
  `${agentsPath(workspaceId)}/${agentId}`;

/** Opens on a new message in a thread that only its person sees. */
export const onlyMePath = (workspaceId: string, agentId: string) =>
  agentPath(workspaceId, agentId) + "?for=me";

export const agentSettingsPath = (workspaceId: string, agentId: string) =>
  `${agentPath(workspaceId, agentId)}/settings`;

/** What the agent knows about whoever opens it. */
export const agentNotePath = (workspaceId: string, agentId: string) =>
  `${agentPath(workspaceId, agentId)}/note`;

export const agentComputerPath = (workspaceId: string, agentId: string) =>
  `${agentSettingsPath(workspaceId, agentId)}/computer`;

/** The draft of a skill that came from showing a task in a thread. */
export const draftPath = (
  workspaceId: string,
  agentId: string,
  conversationId: string,
  recordingId: string,
) => `${agentPath(workspaceId, agentId)}/threads/${conversationId}/drafts/${recordingId}`;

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

export const isSameRoles = (one: AgentRoles, other: AgentRoles) =>
  (["reads", "edits"] as const).every(
    (grant) =>
      one[grant].length === other[grant].length &&
      one[grant].every((id) => other[grant].includes(id)),
  );

/**
 * What the roles of a public agent mean for it and for one person, as the server decides it.
 * `mine` are the roles this person is in.
 */
export function accessWith(
  roles: AgentRoles,
  readRoles: Array<ReadRole>,
  person: { userId: string; isOwner: boolean; isAdmin: boolean },
) {
  const mine = readRoles.filter(({ memberIds }) => memberIds.includes(person.userId));
  const isMine = (id: string) => mine.some((role) => role.id === id);
  const reads = readRoles.filter(({ id }) => roles.reads.includes(id));
  const readsEveryPage = person.isOwner || mine.some(({ unrestricted }) => unrestricted);
  return {
    mine,
    reads,
    /** The roles it reads with that this person is not in. */
    missing: readsEveryPage ? [] : reads.filter(({ id }) => !isMine(id)),
    canEdit: person.isOwner || person.isAdmin || roles.edits.some(isMine),
  };
}

/** What a public agent can read, and who can ask it about that. */
export function describeReads(reads: Array<ReadRole>, workspace: string): string {
  const names = formatNames(reads.map(({ name }) => name));
  const everything = reads.filter(({ unrestricted }) => unrestricted);
  const pages =
    everything.length > 0
      ? `It reads every page of ${workspace}, because ${formatNames(everything.map(({ name }) => name))} ${everything.length === 1 ? "does" : "do"}.`
      : reads.length > 0
        ? `It reads the pages that are open to everyone and those open to ${names}.`
        : "It reads the pages that are open to everyone, and no others.";
  const people =
    reads.length === 0
      ? `Everyone in ${workspace} can use it and read its shared threads.`
      : `${reads.length === 1 ? `People in ${names}` : `People who are in all of ${names}`} can use it and read its shared threads. So can whoever reads every page. They can ask it about everything it reads.`;
  return `${pages} ${people}`;
}

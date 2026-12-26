import { agentInput } from "@company/shared";
import type { Agent, AgentInput, AskModel } from "@company/shared";

export const agentsPath = (workspaceId: string) => `/w/${workspaceId}/agents`;

export const agentPath = (workspaceId: string, agentId: string) =>
  `${agentsPath(workspaceId)}/${agentId}`;

export const agentSettingsPath = (workspaceId: string, agentId: string) =>
  `${agentPath(workspaceId, agentId)}/settings`;

/** What someone edits. */
export const inputOf = ({ name, face, newest: { instructions, model } }: Agent): AgentInput => ({
  name,
  face,
  instructions,
  model,
});

export const baseOf = ({ name, face, newest }: Agent) => ({ version: newest.number, name, face });

export const isSameModel = (one: AskModel | null, other: AskModel | null) =>
  one?.connectionId === other?.connectionId && one?.model === other?.model;

/** Whether two versions make an agent work the same way. */
export const isSameWork = (
  one: Pick<AgentInput, "instructions" | "model">,
  other: Pick<AgentInput, "instructions" | "model">,
) => one.instructions === other.instructions && isSameModel(one.model, other.model);

export const isSameInput = (one: AgentInput, other: AgentInput) =>
  one.name === other.name && one.face === other.face && isSameWork(one, other);

/** What is wrong, with the name of each field. */
export const problemsOf = (input: AgentInput) =>
  (agentInput.safeParse(input).error?.issues ?? []).map(({ path, message }) => ({
    field: String(path[0]),
    message,
  }));

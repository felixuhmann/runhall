import { agentInput } from "@company/shared";
import type { Agent, AgentInput } from "@company/shared";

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

export const isSameInput = (one: AgentInput, other: AgentInput) =>
  one.name === other.name &&
  one.face === other.face &&
  one.instructions === other.instructions &&
  one.model?.connectionId === other.model?.connectionId &&
  one.model?.model === other.model?.model;

/** What is wrong, with the name of each field. */
export const problemsOf = (input: AgentInput) =>
  (agentInput.safeParse(input).error?.issues ?? []).map(({ path, message }) => ({
    field: String(path[0]),
    message,
  }));

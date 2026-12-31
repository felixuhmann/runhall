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

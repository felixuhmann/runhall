import type { AudienceChoice } from "./skill.ts";

export const skillsPath = (workspaceId: string) => `/w/${workspaceId}/connections/skills`;

export const skillPath = (workspaceId: string, skillId: string) =>
  `${skillsPath(workspaceId)}/${skillId}`;

export const pluginsPath = (workspaceId: string) => `/w/${workspaceId}/connections/plugins`;

/** Where someone adds a skill or a plugin for `agentId`, or for the audience that has it already. */
export const audienceSearch = (audience: AudienceChoice) =>
  "?for=" + (audience.kind === "agent" ? (audience.agentId ?? "") : audience.kind);

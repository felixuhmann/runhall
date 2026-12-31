/** The place of a skill in the plugin that brought it. */
export type Part =
  | { pluginId: string; pluginFolder: string }
  | { pluginId: null; pluginFolder: null };
export const ALONE: Part = { pluginId: null, pluginFolder: null };

/** Whether an agent has any, of the workspace or of a connected server. */
export const hasSkills = ({
  skills,
  serverSkills,
}: {
  skills: Array<unknown>;
  serverSkills: Array<unknown>;
}) => skills.length + serverSkills.length > 0;

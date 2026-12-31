/** The place of a skill in the plugin that brought it. */
export type Part =
  | { pluginId: string; pluginFolder: string }
  | { pluginId: null; pluginFolder: null };
export const ALONE: Part = { pluginId: null, pluginFolder: null };

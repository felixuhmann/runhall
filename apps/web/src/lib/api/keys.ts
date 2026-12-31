export const meKey = ["me"];
/** Everything cached for one workspace sits under this, so it can be reloaded or forgotten at once. */
export const workspaceKey = (workspaceId: string) => ["w", workspaceId];

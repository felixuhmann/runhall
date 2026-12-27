export function removeComputers(url: string | undefined): Promise<void>;
/** What the only computer of an agent is called in Docker. */
export function computerOf(url: string, agentId: string): Promise<string>;

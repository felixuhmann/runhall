import type { AgentSummary, McpServer, ToolAccount } from "@company/shared";

/** What is known about the servers that a skill names, for one agent or for this person. */
interface NeedsContext {
  /** Null for the threads of this person with any agent. */
  agent: AgentSummary | null;
  /** How the agent stands to each server. */
  states: Array<{ name: string; state: "ready" | "choose" | "connect" }>;
  /** The servers with their accounts. Empty when nobody here has to connect one. */
  servers: Array<McpServer>;
  /** Whether this person adds servers for everyone. */
  canManage: boolean;
}

/** What someone has to do before a skill has the server. */
export type Need =
  | { kind: "chooseTools" }
  | { kind: "chooseServer" }
  | { kind: "connect"; server: McpServer; account: ToolAccount | undefined }
  | { kind: "add" }
  | { kind: "ask"; text: string };

const isPublic = (agent: AgentSummary | null) => agent?.access.kind === "public";

/** Whether the servers have to be known too, because someone here may connect an account. */
export const needsAccounts = (
  names: Array<string>,
  { agent, states }: Pick<NeedsContext, "agent" | "states">,
) =>
  agent === null ||
  ((agent.canEdit || !isPublic(agent)) &&
    states.some(({ name, state }) => state === "connect" && names.includes(name)));

/** Null when the skill has this server already. */
export function needOf(
  name: string,
  { agent, states, servers, canManage }: NeedsContext,
): Need | null {
  const matches = servers.filter(
    (server) => server.name === name && (!server.agent || server.agent.id === agent?.id),
  );
  const own = isPublic(agent) ? "agent" : "me";
  const state = states.find((server) => server.name === name)?.state;
  const isReady = agent
    ? state === "ready"
    : matches.some(({ accounts }) =>
        accounts.some((account) => account.owner.kind === "me" && account.status === "ready"),
      );
  if (isReady) {
    return null;
  }
  if (agent && state === "choose") {
    return agent.canEdit
      ? { kind: "chooseTools" }
      : { kind: "ask", text: `Ask someone who can edit ${agent.name} to choose its tools.` };
  }
  if (agent && state === "connect" && isPublic(agent) && !agent.canEdit) {
    return { kind: "ask", text: `Ask someone who can edit ${agent.name} to connect it.` };
  }
  const [server] = matches;
  if (server) {
    return matches.length === 1
      ? {
          kind: "connect",
          server,
          account: server.accounts.find(({ owner }) => owner.kind === own),
        }
      : { kind: "chooseServer" };
  }
  if (canManage || agent?.canEdit) {
    return { kind: "add" };
  }
  return {
    kind: "ask",
    text: agent
      ? `Ask someone who can edit ${agent.name} to add this server.`
      : "Ask an admin to add this server.",
  };
}

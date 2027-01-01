import type { AgentTool, ChosenTools, McpServer, ToolAccount } from "@company/shared";

/** Whether the account still offers a tool as it was when someone chose it. */
export const isOffered = (
  { name, fingerprint }: Pick<ChosenTools[number], "name" | "fingerprint">,
  account: Pick<ToolAccount, "status" | "tools"> | undefined,
) =>
  account?.status === "ready" &&
  account.tools.some((tool) => tool.name === name && tool.fingerprint === fingerprint);

/** Which account an agent uses on a server, or where the server is. */
export function describeServer(
  { accounts: [account], address, agent }: Pick<McpServer, "accounts" | "address" | "agent">,
  isPublic: boolean,
): string {
  if (account?.owner.kind === "workspace") {
    const problem = account.status === "ready" ? "" : " · Reconnect needed";
    return `Workspace default · ${account.label}${problem}`;
  }
  return !account && isPublic && !agent ? "No workspace default" : address;
}

/** Who allowed a tool for good, and where. */
export function describeGrant({ by, scope }: Pick<AgentTool["grants"][number], "by" | "scope">) {
  switch (scope) {
    case "everyone":
      return `Always allowed by ${by}, for everyone`;
    case "person":
      return `Always allowed by ${by}, for their own threads`;
    case "routine":
      return `Allowed by ${by} in one routine`;
    default:
      return `Allowed by ${by} in one thread`;
  }
}

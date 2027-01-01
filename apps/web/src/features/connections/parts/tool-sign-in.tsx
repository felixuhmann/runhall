import type { McpServer, ToolAccount, ToolOwner } from "@company/shared";
import { AddServer } from "./add-server.tsx";
import { ConnectAccount } from "./connect-account.tsx";

export type Setup =
  /** `agentId` is chosen already. It is null for every agent, and undefined to ask. */
  | { kind: "server"; name?: string; agentId: string | null | undefined }
  | {
      kind: "account";
      server: McpServer;
      owner: ToolOwner;
      account: ToolAccount | undefined;
      title: string;
    };

export const ToolSignIn = ({ setup, close }: { setup: Setup; close: () => void }) =>
  setup.kind === "server" ? (
    <AddServer {...setup} close={close} />
  ) : (
    <ConnectAccount {...setup} close={close} />
  );

import { z } from "zod";
import { agent } from "../agents/agent.ts";
import { agentPath, nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import {
  accountAction,
  mcpServer,
  serverInput,
  setToolsInput,
  signInResult,
  toolSignInInput,
} from "./connection.ts";

const serverPath = `${workspacePath}/mcp-servers/:serverId` as const;

export const connectionsEndpoints = {
  /** Those for every agent, and those of one agent that the caller can use or edit. */
  mcpServers: {
    method: "GET",
    path: `${workspacePath}/mcp-servers`,
    input: nothing,
    output: z.array(mcpServer),
  },
  /**
   * Owners and admins add one for every agent. Whoever can edit an agent adds one for it. The same
   * people remove it.
   */
  addServer: { method: "PUT", path: serverPath, input: serverInput, output: nothing },
  removeServer: {
    method: "DELETE",
    path: serverPath,
    input: nothing,
    output: nothing,
  },
  connectAccount: {
    method: "POST",
    path: `${serverPath}/connections`,
    input: toolSignInInput,
    output: signInResult,
  },
  changeAccount: {
    method: "PATCH",
    path: `${serverPath}/connections`,
    input: accountAction,
    output: nothing,
  },
  agentServers: {
    method: "GET",
    path: `${agentPath}/servers`,
    input: nothing,
    output: z.array(mcpServer),
  },
  setAgentTools: { method: "PUT", path: `${agentPath}/tools`, input: setToolsInput, output: agent },
} as const satisfies Endpoints;

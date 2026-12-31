import { z } from "zod";
import { agent } from "../agents/agent.ts";
import { agentPath, inWorkspace, nothing, ofAgent, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import {
  accountAction,
  mcpServer,
  serverInput,
  setToolsInput,
  signInResult,
  toolSignInInput,
} from "./connection.ts";

const serverPath = `${workspacePath}/mcp-servers/:serverId` as const;
const ofServer = inWorkspace.extend({ serverId: id });

export const toolServers = {
  /** Those for every agent, and those of one agent that the caller can use or edit. */
  list: {
    method: "GET",
    path: `${workspacePath}/mcp-servers`,
    param: inWorkspace,
    response: z.array(mcpServer),
  },
  /**
   * Owners and admins add one for every agent. Whoever can edit an agent adds one for it. The same
   * people remove it.
   */
  add: { method: "PUT", path: serverPath, param: ofServer, json: serverInput, response: nothing },
  remove: { method: "DELETE", path: serverPath, param: ofServer, response: nothing },
  connect: {
    method: "POST",
    path: `${serverPath}/connections`,
    param: ofServer,
    json: toolSignInInput,
    response: signInResult,
  },
  changeAccount: {
    method: "PATCH",
    path: `${serverPath}/connections`,
    param: ofServer,
    json: accountAction,
    response: nothing,
  },
  listOfAgent: {
    method: "GET",
    path: `${agentPath}/servers`,
    param: ofAgent,
    response: z.array(mcpServer),
  },
  setToolsOfAgent: {
    method: "PUT",
    path: `${agentPath}/tools`,
    param: ofAgent,
    json: setToolsInput,
    response: agent,
  },
} as const satisfies Contracts;

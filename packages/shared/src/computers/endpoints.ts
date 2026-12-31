import { agentPath, conversationPath, nothing } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { computer, desktop } from "./computer.ts";

const computerPath = `${agentPath}/computer` as const;

export const computersEndpoints = {
  desktop: { method: "GET", path: `${conversationPath}/computer`, input: nothing, output: desktop },
  /** Binary VNC over WebSocket. The API checks the thread and the session throughout. */
  screen: {
    method: "GET",
    path: `${conversationPath}/computer/screen`,
    input: nothing,
    output: nothing,
  },
  takeOver: {
    method: "PUT",
    path: `${conversationPath}/computer/driver`,
    input: nothing,
    output: desktop,
  },
  handBack: {
    method: "DELETE",
    path: `${conversationPath}/computer/driver`,
    input: nothing,
    output: desktop,
  },

  /** The one the caller works on with this agent: their own with a private one, else the agent's. */
  computer: { method: "GET", path: computerPath, input: nothing, output: computer },
  /** Asks a worker. Repeating this while it wakes up changes nothing. */
  wakeComputer: {
    method: "POST",
    path: `${computerPath}/wake`,
    input: nothing,
    output: computer,
  },
  /** Gives a lost computer an empty home folder and wakes it up. Changes nothing for any other. */
  resetComputer: {
    method: "POST",
    path: `${computerPath}/reset`,
    input: nothing,
    output: computer,
  },
} as const satisfies Endpoints;

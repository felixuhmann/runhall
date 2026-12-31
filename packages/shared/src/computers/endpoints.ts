import { agentPath, conversationPath, ofAgent, ofConversation } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { computer, desktop } from "./computer.ts";

const computerPath = `${agentPath}/computer` as const;

export const computers = {
  /** The one the caller works on with this agent: their own with a private one, else the agent's. */
  read: { method: "GET", path: computerPath, param: ofAgent, response: computer },
  /** Asks a worker. Repeating this while it wakes up changes nothing. */
  wake: { method: "POST", path: `${computerPath}/wake`, param: ofAgent, response: computer },
  /** Gives a lost computer an empty home folder and wakes it up. Changes nothing for any other. */
  reset: { method: "POST", path: `${computerPath}/reset`, param: ofAgent, response: computer },
} as const satisfies Contracts;

export const desktops = {
  read: {
    method: "GET",
    path: `${conversationPath}/computer`,
    param: ofConversation,
    response: desktop,
  },
  /** Binary VNC over WebSocket. The API checks the thread and the session throughout. */
  watch: {
    method: "GET",
    path: `${conversationPath}/computer/screen`,
    param: ofConversation,
  },
  takeOver: {
    method: "PUT",
    path: `${conversationPath}/computer/driver`,
    param: ofConversation,
    response: desktop,
  },
  handBack: {
    method: "DELETE",
    path: `${conversationPath}/computer/driver`,
    param: ofConversation,
    response: desktop,
  },
} as const satisfies Contracts;

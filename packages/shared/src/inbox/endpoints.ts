import { inWorkspace, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { inbox as inboxList } from "./inbox.ts";

export const inbox = {
  /**
   * What waits for the caller: open cards of threads they own or that name them, and news of threads
   * they own. A snoozed thread stays out until its time comes.
   */
  list: { method: "GET", path: `${workspacePath}/inbox`, param: inWorkspace, response: inboxList },
} as const satisfies Contracts;

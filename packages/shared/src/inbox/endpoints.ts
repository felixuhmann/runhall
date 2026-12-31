import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { inbox } from "./inbox.ts";

export const inboxEndpoints = {
  /**
   * What waits for the caller: open cards of threads they own or that name them, and news of threads
   * they own. A snoozed thread stays out until its time comes.
   */
  inbox: { method: "GET", path: `${workspacePath}/inbox`, input: nothing, output: inbox },
} as const satisfies Endpoints;

import { conversationPath, nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { inboxRequest } from "../inbox/inbox.ts";
import { commandNow } from "../threads/command.ts";
import { conversation, stopInput } from "../threads/conversation.ts";
import { decideInput, requestCard, requestContent } from "../threads/request.ts";

const commandPath = `${conversationPath}/commands/:commandId` as const;
const requestPath = `${workspacePath}/requests/:requestId` as const;

export const runsEndpoints = {
  /** One card as the inbox shows it, also once it is decided. */
  request: { method: "GET", path: `${requestPath}/card`, input: nothing, output: inboxRequest },
  /** What a card asks or wants to do. It never changes. */
  requestContent: {
    method: "GET",
    path: requestPath,
    input: nothing,
    output: requestContent,
  },
  /**
   * The first decision counts. Everyone after it gets the card as it was decided, also whoever sends
   * the same decision again. Whoever sees the card decides, in the thread whose agent asked or in one
   * that it works for. Answers `invalid` when the decision does not fit the card, and
   * `forbidden` for Always from someone who cannot use the agent.
   */
  decide: { method: "POST", path: requestPath, input: decideInput, output: requestCard },
  /**
   * Allows the tool of a card that expired for the routine that asked, from its next run on. What the
   * card shows does not happen. `askAgain` takes it back.
   */
  allowInRoutine: {
    method: "POST",
    path: `${requestPath}/allow-in-routine`,
    input: nothing,
    output: requestCard,
  },
  /** Takes back what someone allowed on this card beyond its one call, and nothing else. */
  askAgain: {
    method: "POST",
    path: `${requestPath}/ask-again`,
    input: nothing,
    output: requestCard,
  },
  stopTask: {
    method: "POST",
    path: `${conversationPath}/tasks/:taskId/stop`,
    input: nothing,
    output: conversation,
  },
  /**
   * Continues what waits for a person in the task or below it, as Continue does in a thread, also
   * for someone who cannot open the thread that is paused. Answers with the thread that handed the
   * task over. When it refuses, `blocked` is the thread that can go on with another model.
   */
  continueTask: {
    method: "POST",
    path: `${conversationPath}/tasks/:taskId/continue`,
    input: nothing,
    output: conversation,
  },
  /** Stops the named run and its open tasks, also when the run itself has ended. */
  stopRun: {
    method: "POST",
    path: `${conversationPath}/stop`,
    input: stopInput,
    output: conversation,
  },
  /** Asks the computer how a command stands. `commandId` is the `id` in its change. */
  command: { method: "GET", path: commandPath, input: nothing, output: commandNow },
  /** Ends one command and nothing else, for everyone who sees the thread. */
  stopCommand: {
    method: "POST",
    path: `${commandPath}/stop`,
    input: nothing,
    output: commandNow,
  },
} as const satisfies Endpoints;

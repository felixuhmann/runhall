import { z } from "zod";
import {
  conversationPath,
  inWorkspace,
  nothing,
  ofConversation,
  workspacePath,
} from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { inboxRequest } from "../inbox/inbox.ts";
import { id } from "../primitives.ts";
import { commandNow } from "../threads/command.ts";
import { conversation, stopInput } from "../threads/conversation.ts";
import { decideInput, requestCard, requestContent } from "../threads/request.ts";

const commandPath = `${conversationPath}/commands/:commandId` as const;
const requestPath = `${workspacePath}/requests/:requestId` as const;
const ofRequest = inWorkspace.extend({ requestId: id });
const ofTask = ofConversation.extend({ taskId: id });
const ofCommand = ofConversation.extend({ commandId: z.string() });

export const requests = {
  /** One card as the inbox shows it, also once it is decided. */
  readCard: {
    method: "GET",
    path: `${requestPath}/card`,
    param: ofRequest,
    response: inboxRequest,
  },
  /** What a card asks or wants to do. It never changes. */
  readContent: { method: "GET", path: requestPath, param: ofRequest, response: requestContent },
  /**
   * The first decision counts. Everyone after it gets the card as it was decided, also whoever sends
   * the same decision again. Whoever sees the card decides, in the thread whose agent asked or in one
   * that it works for. Answers `invalid` when the decision does not fit the card, and
   * `forbidden` for Always from someone who cannot use the agent.
   */
  decide: {
    method: "POST",
    path: requestPath,
    param: ofRequest,
    json: decideInput,
    response: requestCard,
  },
  /**
   * Allows the tool of a card that expired for the routine that asked, from its next run on. What the
   * card shows does not happen. `askAgain` takes it back.
   */
  allowInRoutine: {
    method: "POST",
    path: `${requestPath}/allow-in-routine`,
    param: ofRequest,
    response: requestCard,
  },
  /** Takes back what someone allowed on this card beyond its one call, and nothing else. */
  askAgain: {
    method: "POST",
    path: `${requestPath}/ask-again`,
    param: ofRequest,
    response: requestCard,
  },
} as const satisfies Contracts;

export const runs = {
  /** Stops the named run and its open tasks, also when the run itself has ended. */
  stop: {
    method: "POST",
    path: `${conversationPath}/stop`,
    param: ofConversation,
    json: stopInput,
    response: conversation,
  },
} as const satisfies Contracts;

export const tasks = {
  stop: {
    method: "POST",
    path: `${conversationPath}/tasks/:taskId/stop`,
    param: ofTask,
    response: conversation,
  },
  /**
   * Continues what waits for a person in the task or below it, as Continue does in a thread, also
   * for someone who cannot open the thread that is paused. Answers with the thread that handed the
   * task over. When it refuses, `blocked` is the thread that can go on with another model.
   */
  continue: {
    method: "POST",
    path: `${conversationPath}/tasks/:taskId/continue`,
    param: ofTask,
    response: conversation,
  },
} as const satisfies Contracts;

export const commands = {
  /** Asks the computer how a command stands. `commandId` is the `id` in its change. */
  read: { method: "GET", path: commandPath, param: ofCommand, response: commandNow },
  /** Ends one command and nothing else, for everyone who sees the thread. */
  stop: { method: "POST", path: `${commandPath}/stop`, param: ofCommand, response: commandNow },
} as const satisfies Contracts;

import { conversationPath, nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { askInput, companyInput, conversation, sayInput } from "./conversation.ts";
import { shareInput, sharePreview, sharePreviewInput } from "./share.ts";
import { stepResults } from "./step.ts";
import {
  conversationList,
  conversationsInput,
  organizeInput,
  readInput,
  thread,
  threadPeople,
} from "./thread.ts";

export const threadsEndpoints = {
  /**
   * The caller's own and the shared ones, of one agent or of all, in one place, newest activity
   * first. The input holds where the page before ended.
   */
  conversations: {
    method: "POST",
    path: `${workspacePath}/conversations`,
    input: conversationsInput,
    output: conversationList,
  },
  /** One thread as the lists show it. */
  thread: { method: "GET", path: `${conversationPath}/thread`, input: nothing, output: thread },
  /**
   * Snoozing, settling, waking and Undo answer `changed_elsewhere` when the thread has moved on since
   * `base`, and renaming when it has another title by now. Asking for what already applies changes
   * nothing. Settling answers `still_working` while a run works, and `request_open` while a card waits for a
   * person. Both count tasks below. Assigning answers `invalid` in an
   * Only me thread, and `not_a_reader` for someone who cannot open the thread.
   */
  organize: {
    method: "POST",
    path: `${conversationPath}/organize`,
    input: organizeInput,
    output: thread,
  },
  /** The caller saw what happened in the thread up to then, so it is no news for them any more. */
  readThread: {
    method: "POST",
    path: `${conversationPath}/read`,
    input: readInput,
    output: nothing,
  },
  /** Who can own the thread: everyone who can open it, by name. */
  threadPeople: {
    method: "GET",
    path: `${conversationPath}/people`,
    input: nothing,
    output: threadPeople,
  },
  /**
   * The client picks the ID, so repeating the request returns the same conversation. Repeating it
   * with another question, files or agent answers `already_created`. Answers `skill_gone` when a
   * skill it starts is archived or not for this agent, `file_gone` when a file was deleted before it
   * was sent, `invalid` for a shared thread with anything but a public agent, `model_removed` when
   * the one it names is gone or the agent has none, and `budget_used_up` when its provider has used
   * what the owner allows in a month.
   */
  ask: { method: "PUT", path: conversationPath, input: askInput, output: conversation },
  conversation: { method: "GET", path: conversationPath, input: nothing, output: conversation },
  /** What a finished step looked at, as it was then. */
  stepResults: {
    method: "GET",
    path: `${conversationPath}/steps/:position`,
    input: nothing,
    output: stepResults,
  },
  /**
   * Server-sent events. Each holds this output with only the events that are new, and with the
   * earlier runs only when a run has begun or ended. Its ID is the position of the last event.
   * `Last-Event-ID` resumes after that position. The stream of a shared thread goes on while nothing
   * runs, because someone else can write. Every stream ends with the session or the caller's access,
   * and others once neither a run nor a card is open.
   */
  conversationStream: {
    method: "GET",
    path: `${conversationPath}/stream`,
    input: nothing,
    output: conversation,
  },
  /**
   * Adds to a run that is under way, continues one that is paused, and asks a follow-up when the
   * last one has ended. In a shared thread, text that begins with @ and the name of someone in the
   * workspace is for them. It starts and continues nothing, and the agent reads it with the next
   * message. Repeating the request does it once. Repeating it with another text or files answers
   * `already_created`, and a file that is gone answers `file_gone`. Continuing and following up
   * refuse like `ask`, and with `model_removed` as long as the thread has no model. Answers
   * `skill_gone` like `ask`. A model other than the thread's answers `changed_elsewhere`, unless the
   * thread is paused for its model, as `mayChangeModel` says. Then it goes on with that one. A thread
   * that went on without its device can also take one with a later message.
   */
  say: {
    method: "POST",
    path: `${conversationPath}/messages`,
    input: sayInput,
    output: conversation,
  },
  /**
   * What an Only me thread would show the people who can use this public agent. Answers `not_finished`
   * unless its work is complete or stopped, with no task, card or call left open.
   */
  sharePreview: {
    method: "POST",
    path: `${conversationPath}/share/preview`,
    input: sharePreviewInput,
    output: sharePreview,
  },
  /**
   * Copies the messages of an Only me thread into a new Shared one, which starts no work. Repeating
   * the request returns the same thread, and another request with its `id` answers
   * `already_created`. Refuses like the preview, and with `changed_elsewhere` once that would look
   * different.
   */
  share: {
    method: "POST",
    path: `${conversationPath}/share`,
    input: shareInput,
    output: conversation,
  },
  /**
   * Ends a run that waits for the device of the thread, or paused there, and begins a new one on a model
   * of the workspace, in the same Only me thread. The workspace pays from then on. Nothing else
   * moves work that is not done off a device. Answers `changed_elsewhere` when the run is not the one that
   * the person saw, and refuses like `ask`. Repeating the request does it once.
   */
  continueOnCompany: {
    method: "POST",
    path: `${conversationPath}/company`,
    input: companyInput,
    output: conversation,
  },
} as const satisfies Endpoints;

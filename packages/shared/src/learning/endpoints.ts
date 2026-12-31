import { z } from "zod";
import { agent, setLearnsInput } from "../agents/agent.ts";
import { desktop } from "../computers/computer.ts";
import {
  agentPath,
  conversationPath,
  countingNumber,
  inWorkspace,
  nothing,
  ofAgent,
  ofConversation,
  workspacePath,
} from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { skill } from "../skills/skill.ts";
import { conversation } from "../threads/conversation.ts";
import { answerDraftInput, recording, recordingSummary, saveDraftInput } from "./recording.ts";

const takePath = `${conversationPath}/computer/recordings/:recordingId` as const;
const recordingPath = `${workspacePath}/recordings/:recordingId` as const;
const ofRecording = inWorkspace.extend({ recordingId: id });
const ofTake = ofConversation.extend({ recordingId: id });
const ofLesson = ofConversation.extend({ position: countingNumber });

export const learning = {
  /** Whether it looks back on longer work. It applies at once, also to a look that is under way. */
  setLearns: {
    method: "PUT",
    path: `${agentPath}/learns`,
    param: ofAgent,
    json: setLearnsInput,
    response: agent,
  },
  /**
   * Takes back what an agent learned at this position. The text before it comes back as a new
   * version, and a skill that came with it is archived. Answers `changed_elsewhere` when someone
   * changed it since, and changes nothing then. Repeating it does nothing.
   */
  undoLesson: {
    method: "POST",
    path: `${conversationPath}/events/:position/undo`,
    param: ofLesson,
    response: conversation,
  },
} as const satisfies Contracts;

export const recordings = {
  /**
   * Takes the screen over and records what the caller does in the browser. Without a recording in the
   * answer, someone else has the screen. Answers `already_recording` while another one runs.
   */
  start: { method: "PUT", path: takePath, param: ofTake, response: desktop },
  /**
   * Hands the screen back, keeps the recording for a day and has a draft written. Answers `nothing_recorded` when the
   * caller did nothing, `recording_gone` when the computer has forgotten it, and `computer_unavailable`
   * also while a page there hangs. Then it can be repeated.
   */
  finish: { method: "POST", path: takePath, param: ofTake, response: recording },
  /** Deletes it and hands the screen back. */
  cancel: { method: "DELETE", path: takePath, param: ofTake, response: desktop },
  /** Those that the caller made in this thread, the newest first. */
  list: {
    method: "GET",
    path: `${conversationPath}/recordings`,
    param: ofConversation,
    response: z.array(recordingSummary),
  },
  read: { method: "GET", path: recordingPath, param: ofRecording, response: recording },
  /** Has the draft written once more with the answer, or finishes it as it is without one. */
  answerDraft: {
    method: "POST",
    path: `${recordingPath}/answer`,
    param: ofRecording,
    json: answerDraftInput,
    response: recording,
  },
  /** Asks the model again after it gave no draft. */
  retryDraft: {
    method: "POST",
    path: `${recordingPath}/draft`,
    param: ofRecording,
    response: recording,
  },
  /** Adds the skill, as its person corrected it, and deletes the recording. */
  saveDraft: {
    method: "POST",
    path: `${recordingPath}/skill`,
    param: ofRecording,
    json: saveDraftInput,
    response: skill,
  },
  discard: { method: "DELETE", path: recordingPath, param: ofRecording, response: nothing },
} as const satisfies Contracts;

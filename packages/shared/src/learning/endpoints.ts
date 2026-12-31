import { z } from "zod";
import { agent, setLearnsInput } from "../agents/agent.ts";
import { desktop } from "../computers/computer.ts";
import { agentPath, conversationPath, nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { skill } from "../skills/skill.ts";
import { conversation } from "../threads/conversation.ts";
import { answerDraftInput, recording, recordingSummary, saveDraftInput } from "./recording.ts";

const takePath = `${conversationPath}/computer/recordings/:recordingId` as const;
const recordingPath = `${workspacePath}/recordings/:recordingId` as const;

export const learningEndpoints = {
  /** Whether it looks back on longer work. It applies at once, also to a look that is under way. */
  setLearns: { method: "PUT", path: `${agentPath}/learns`, input: setLearnsInput, output: agent },
  /**
   * Takes the screen over and records what the caller does in the browser. Without a recording in the
   * answer, someone else has the screen. Answers `already_recording` while another one runs.
   */
  startRecording: { method: "PUT", path: takePath, input: nothing, output: desktop },
  /**
   * Hands the screen back, keeps the recording for a day and has a draft written. Answers `nothing_recorded` when the
   * caller did nothing, `recording_gone` when the computer has forgotten it, and `computer_unavailable`
   * also while a page there hangs. Then it can be repeated.
   */
  finishRecording: { method: "POST", path: takePath, input: nothing, output: recording },
  /** Deletes it and hands the screen back. */
  cancelRecording: { method: "DELETE", path: takePath, input: nothing, output: desktop },
  /** Those that the caller made in this thread, the newest first. */
  recordings: {
    method: "GET",
    path: `${conversationPath}/recordings`,
    input: nothing,
    output: z.array(recordingSummary),
  },
  recording: { method: "GET", path: recordingPath, input: nothing, output: recording },
  /** Has the draft written once more with the answer, or finishes it as it is without one. */
  answerDraft: {
    method: "POST",
    path: `${recordingPath}/answer`,
    input: answerDraftInput,
    output: recording,
  },
  /** Asks the model again after it gave no draft. */
  retryDraft: {
    method: "POST",
    path: `${recordingPath}/draft`,
    input: nothing,
    output: recording,
  },
  /** Adds the skill, as its person corrected it, and deletes the recording. */
  saveDraft: {
    method: "POST",
    path: `${recordingPath}/skill`,
    input: saveDraftInput,
    output: skill,
  },
  discardRecording: { method: "DELETE", path: recordingPath, input: nothing, output: nothing },
  /**
   * Takes back what an agent learned at this position. The text before it comes back as a new
   * version, and a skill that came with it is archived. Answers `changed_elsewhere` when someone
   * changed it since, and changes nothing then. Repeating it does nothing.
   */
  undoLesson: {
    method: "POST",
    path: `${conversationPath}/events/:position/undo`,
    input: nothing,
    output: conversation,
  },
} as const satisfies Endpoints;

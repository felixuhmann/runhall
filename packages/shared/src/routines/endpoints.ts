import { z } from "zod";
import { agentPath, inWorkspace, nothing, ofAgent, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { readInput } from "../threads/thread.ts";
import { watchableTool } from "./change-start.ts";
import {
  changeRoutineInput,
  listedRoutine,
  routine,
  routineHistory,
  routineHistoryInput,
  routineSummary,
  startRoutineInput,
  trashedRoutine,
} from "./routine.ts";
import { createRoutineInput, editRoutineInput } from "./saving.ts";
import { routineSuggestion } from "./suggestion.ts";

const routinePath = `${workspacePath}/routines/:routineId` as const;
const ofRoutine = inWorkspace.extend({ routineId: id });
const suggestionPath = `${workspacePath}/routine-suggestions/:suggestionId` as const;
const ofSuggestion = inWorkspace.extend({ suggestionId: id });

export const routines = {
  /** Those that the caller sees, by name. */
  listOfAgent: {
    method: "GET",
    path: `${agentPath}/routines`,
    param: ofAgent,
    response: z.array(routineSummary),
  },
  /** The connected tools that a routine of this agent can look with, for whoever can use it. */
  listWatchable: {
    method: "GET",
    path: `${agentPath}/watchable-tools`,
    param: ofAgent,
    response: z.array(watchableTool),
  },
  /** All that the caller sees, with whether each does its work, by name. */
  list: {
    method: "GET",
    path: `${workspacePath}/routines`,
    param: inWorkspace,
    response: z.array(listedRoutine),
  },
  /** What agents proposed and nobody added or dismissed yet, the newest first. */
  listSuggestions: {
    method: "GET",
    path: `${workspacePath}/routine-suggestions`,
    param: inWorkspace,
    response: z.array(routineSuggestion),
  },
  readSuggestion: {
    method: "GET",
    path: suggestionPath,
    param: ofSuggestion,
    response: routineSuggestion,
  },
  /** For everyone who sees it. One that is added or dismissed already stays so. */
  dismissSuggestion: {
    method: "DELETE",
    path: suggestionPath,
    param: ofSuggestion,
    response: routineSuggestion,
  },
  /**
   * Answers `routine_refused` with the setting that has to change, `already_created` when the ID belongs
   * to something else, and `changed_elsewhere` when someone else added this suggestion.
   */
  create: {
    method: "POST",
    path: `${workspacePath}/routines`,
    param: inWorkspace,
    json: createRoutineInput,
    response: routine,
  },
  /** Those in Trash that the caller could see before, the last one first. */
  listTrash: {
    method: "GET",
    path: `${workspacePath}/routines/trash`,
    param: inWorkspace,
    response: z.array(trashedRoutine),
  },
  read: { method: "GET", path: routinePath, param: ofRoutine, response: routine },
  /** Its runs and the times that brought none, the newest first, in pages. */
  readHistory: {
    method: "POST",
    path: `${routinePath}/history`,
    param: ofRoutine,
    json: routineHistoryInput,
    response: routineHistory,
  },
  /**
   * Changes its settings. Answers `routine_refused` as above, and `changed_elsewhere` when someone saved
   * others since. What is so already is saved.
   */
  edit: {
    method: "PATCH",
    path: `${routinePath}/settings`,
    param: ofRoutine,
    json: editRoutineInput,
    response: routine,
  },
  /**
   * What is as asked for already stays as it is. Answers `nothing_left` to resume one that has no run or
   * no start left. Stopping it ends its runs like moving it to Trash.
   */
  change: {
    method: "PATCH",
    path: routinePath,
    param: ofRoutine,
    json: changeRoutineInput,
    response: routine,
  },
  /**
   * Its times stay the same. Answers `already_running` while an earlier run works, or while other work
   * goes on in the thread where it answers.
   */
  start: {
    method: "POST",
    path: `${routinePath}/runs`,
    param: ofRoutine,
    json: startRoutineInput,
    response: routine,
  },
  /** Moves it to Trash. A run that works ends, and the threads of its runs stay. */
  trash: { method: "DELETE", path: routinePath, param: ofRoutine, response: nothing },
  /** It comes back with its history, and never on: one that was on is paused. */
  restore: { method: "POST", path: `${routinePath}/restore`, param: ofRoutine, response: routine },
  /** The caller saw what the inbox says about it up to then. */
  markRead: {
    method: "POST",
    path: `${routinePath}/read`,
    param: ofRoutine,
    json: readInput,
    response: nothing,
  },
} as const satisfies Contracts;

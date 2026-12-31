import { z } from "zod";
import { agentPath, nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { readInput } from "../threads/thread.ts";
import {
  changeRoutineInput,
  listedRoutine,
  routine,
  routineHistory,
  routineHistoryInput,
  routineSummary,
  startRoutineInput,
} from "./routine.ts";

const routinePath = `${workspacePath}/routines/:routineId` as const;

export const routinesEndpoints = {
  /** Those that the caller sees, by name. */
  agentRoutines: {
    method: "GET",
    path: `${agentPath}/routines`,
    input: nothing,
    output: z.array(routineSummary),
  },
  /** All that the caller sees, with whether each does its work, by name. */
  routines: {
    method: "GET",
    path: `${workspacePath}/routines`,
    input: nothing,
    output: z.array(listedRoutine),
  },
  routine: { method: "GET", path: routinePath, input: nothing, output: routine },
  /** Its runs and the times that brought none, the newest first, in pages. */
  routineHistory: {
    method: "POST",
    path: `${routinePath}/history`,
    input: routineHistoryInput,
    output: routineHistory,
  },
  /**
   * What is as asked for already stays as it is. Answers `nothing_left` to resume one that has no run or
   * no start left. Stopping it ends its runs like deleting it.
   */
  changeRoutine: { method: "PATCH", path: routinePath, input: changeRoutineInput, output: routine },
  /**
   * Its times stay the same. Answers `already_running` while an earlier run works, or while other work
   * goes on in the thread where it answers.
   */
  startRoutine: {
    method: "POST",
    path: `${routinePath}/runs`,
    input: startRoutineInput,
    output: routine,
  },
  /** Ends a run that works. The threads of its runs stay. */
  deleteRoutine: { method: "DELETE", path: routinePath, input: nothing, output: nothing },
  /** The caller saw what the inbox says about it up to then. */
  readRoutineNews: {
    method: "POST",
    path: `${routinePath}/read`,
    input: readInput,
    output: nothing,
  },
} as const satisfies Endpoints;

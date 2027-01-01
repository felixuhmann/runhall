import { randomUUID } from "node:crypto";
import { routineChange, TRASH_DAYS, whensInZones } from "@company/shared";
import { z } from "zod";
import { isProblem } from "../../../platform/problem.ts";
import { prepared, refusal } from "../../tools/plan.ts";
import { routineOf, workOf, writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf } from "../../tools/wording.text.ts";
import { nextToTell, timesOf } from "../found-routines.service.ts";
import type { RoutineRow } from "../routines.repository.ts";
import type { ChangedRoutine } from "../routines.schemas.ts";
import { beginByHand, moveOn, stopRuns } from "../routines.service.ts";
import { NO_ROUTINE } from "../routines.text.ts";
import { moveToTrash } from "../trash.service.ts";

const controlInput = z.object({
  routineId: z.uuid().toLowerCase(),
  action: z.enum([...routineChange.options, "run_now", "delete", "restore"]),
});

type Control = Exclude<z.output<typeof controlInput>["action"], "restore">;

const TITLES = {
  pause: "Pause a routine",
  resume: "Resume a routine",
  run_now: "Run a routine now",
  stop: "End a routine",
  delete: "Move a routine to Trash",
} as const satisfies Record<Control, string>;

/** Does it and says what became of the routine. A string says why it did nothing. */
async function control(
  call: Call,
  routine: RoutineRow,
  action: Control,
): Promise<Pick<ChangedRoutine, "did" | "text"> | string> {
  const { records, job } = call;
  const { name } = routine;
  if (action === "run_now") {
    if (routine.answersIn === job.conversationId) {
      return `“${name}” answers in this thread, where you work now. Do its work here instead. Nothing was started.`;
    }
    try {
      await beginByHand(records, routine, randomUUID());
    } catch (error) {
      if (isProblem(error) && error.code === "already_running") {
        return `The last run of “${name}”${routine.answersIn ? ", or other work in the thread where it answers," : ""} is not over yet. Nothing was started.`;
      }
      throw error;
    }
    return {
      did: "started",
      text: `Started “${name}” in ${routine.answersIn ? "the thread where it answers" : "a thread of its own"}. Its answer does not come back here, and its times stay the same.`,
    };
  }
  const { personId } = await workOf(call);
  if (action === "delete") {
    await moveToTrash(records, routine, { personId, except: job.conversationId });
    return {
      did: "trashed",
      text: `Moved “${name}” to Trash. It can be restored for ${TRASH_DAYS} days. The threads of its runs stay.`,
    };
  }
  if (action === "stop") {
    await stopRuns(records, routine, job.conversationId);
  }
  const now = await moveOn(records, routine, action, personId).catch((error: unknown) => {
    if (isProblem(error) && error.code === "nothing_left") {
      return null;
    }
    throw error;
  });
  if (!now) {
    return `“${name}” has no run or no start left, or something that its start names was deleted. Give it a new one with save_routine. Nothing changed.`;
  }
  if (now.state === routine.state) {
    return `“${name}” is ${now.state} already. Nothing changed.`;
  }
  if (now.state === "on") {
    return { did: "resumed", text: `“${name}” runs again. Next: ${nextToTell(now)}.` };
  }
  return now.state === "paused"
    ? { did: "paused", text: `“${name}” is paused until someone resumes it.` }
    : { did: "ended", text: `“${name}” is finished and does not run any more.` };
}

/** Brings back one of its own. It never comes back on, because what would have started it went by meanwhile. */
async function prepareRestore(
  { records, agentId }: Call,
  routineId: string,
): Promise<Approvable | string> {
  const inTrash = (await records.routines.trashed()).filter(({ agent }) => agent.id === agentId);
  const routine = inTrash.find(({ id }) => id === routineId);
  if (!routine) {
    const others = inTrash.map(({ id, name }) => `${name} (${id})`);
    return `You have no routine with this ID in Trash. ${others.length > 0 ? `In Trash are ${listOf(others)}.` : "None of yours is there."} Nothing changed.`;
  }
  const { id, name } = routine;
  return {
    title: "Restore a routine",
    content: { kind: "fields", fields: [{ name: "Routine", value: name }] },
    run: async () => {
      await records.routines.setTrashedAt(id, null);
      const output: ChangedRoutine = {
        routine: { id, name },
        did: "restored",
        text: `Restored “${name}” with its history. It does not run by itself.`,
      };
      return { output, isDone: true };
    },
  };
}

async function prepareControl(
  call: Call,
  { routineId, action }: z.output<typeof controlInput>,
): Promise<Approvable | string> {
  const own = await routineOf(call);
  if (own && (own !== routineId || action !== "stop")) {
    return "This is a run of a routine. Here you can only end that routine, with action stop. Nothing changed.";
  }
  if (action === "restore") {
    return prepareRestore(call, routineId);
  }
  const routine = await call.records.routines.lock(routineId);
  if (routine?.agentId !== call.agentId) {
    return NO_ROUTINE;
  }
  const { id, name } = routine;
  return {
    title: TITLES[action],
    content: {
      kind: "fields",
      fields: [
        { name: "Routine", value: name },
        { name: "When to run", value: whensInZones(timesOf(routine)) },
      ],
    },
    run: async () => {
      const done = await control(call, routine, action);
      if (typeof done === "string") {
        return refusal(done);
      }
      const output: ChangedRoutine = { routine: { id, name }, ...done };
      return { output, isDone: true };
    },
  };
}

export const controlRoutine = writes({
  setting: {
    title: "Control routines",
    about: "Pauses, resumes, starts, ends, deletes and restores its routines.",
  },
  description: `Controls one of your routines. pause keeps it for later, and resume lets it run at its next time. run_now starts it at once where it answers and leaves its times as they are. stop ends it because its work is over, also from inside its own run. delete moves it to Trash for everyone who has it, so use it only when a person asks. There it never runs, and after ${TRASH_DAYS} days it is gone for good. restore brings it back from Trash with its history, and it does not run by itself then. With an ID that is not in Trash, the answer says which of your routines are. stop and delete also end a run that works or waits, and its cards expire, except where a person wrote in its thread or it answers in a thread that was there before. run_now takes the place of a run that waits. When a person no longer wants you to come back, use stop. To change what it does or when, use save_routine.`,
  input: controlInput,
  // Ending a run walks down its tasks.
  exclusive: ({ action }) => !["pause", "resume", "restore"].includes(action),
  agentIds: ({ action }) => (action === "run_now" ? [null] : []),
  ...prepared(prepareControl),
});

import { modelKey } from "@company/shared";
import type { ThreadModel } from "@company/shared";
import type { ModelMessage, ToolSet } from "ai";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { LookBack } from "../../platform/queue.ts";
import { ASIDE } from "../devices/turns.rules.ts";
import { deviceTurns } from "../devices/turns.service.ts";
import { findPlace } from "../models/open-model.service.ts";
import { requestModel } from "../models/request.client.ts";
import { placeOf, ruleFor } from "../runs/calls.service.ts";
import { hasMacCalls, openCalls, paired, withoutOldReasoning } from "../runs/history.rules.ts";
import { instructionsFor } from "../runs/instructions.text.ts";
import { namedIn } from "../runs/runs.schemas.ts";
import type { UsedSkill } from "../skills/skills.schemas.ts";
import { messagesWithin } from "../threads/sharing.rules.ts";
import { prepareWrite, ruleOf, toolsFor } from "../tools/registry.ts";
import type { RunContext } from "../tools/tool.ts";
import { LOOK_BACK_REQUESTS } from "./look-back.rules.ts";
import { LEARNS_WITH, LOOK_BACK_PROMPT, LOOK_BACK_TOOLS } from "./look-back.text.ts";

const REFUSED = "You are only looking back. Nothing was done.";

/**
 * Keep the built-in tools for the provider's cache, which a session of its own on a device has not.
 * Outside calls and server skills are never offered during a look back, even if the run used them.
 */
const whileLookingBack = (tools: ToolSet, onDevice: boolean): ToolSet =>
  Object.fromEntries(
    Object.entries(tools)
      .filter(([name]) => LOOK_BACK_TOOLS.has(name) || !onDevice)
      .map(([name, tool]) => [
        name,
        LOOK_BACK_TOOLS.has(name) || !tool.execute
          ? tool
          : { ...tool, execute: async () => REFUSED },
      ]),
  );

/**
 * After longer work, an agent reads the thread once more and changes at most one skill. Nobody asked
 * for it, so anything that comes up ends it: whatever is added to the thread, an Undo included, a
 * used up budget, a model that fails, a device that is away or whose plan refuses, an agent that is
 * deleted or no longer learns. It does only what its tools may do without asking, because nobody waits
 * for a card, and it does not get the note about the person. Only what it learned shows in the thread.
 */
export async function lookBack(runtime: Runtime, job: LookBack, signal: AbortSignal) {
  const { database } = runtime;
  const reader = await database.threadReader(job.workspaceId, job.conversationId);
  if (!reader) {
    return;
  }
  const inRecords: InRecords = (work) =>
    enterAs(database, job.workspaceId, reader, ({ records }) => work(records));
  // Of two workers with the same job, only one pays for a model.
  const upTo = await inRecords(async ({ lookBacks, events }) =>
    (await lookBacks.takeLookBack(job))
      ? ((await events.latest(job.conversationId))?.position ?? 0)
      : null,
  );
  if (upTo === null) {
    return;
  }
  const isDue: IsDue = ({ lookBacks }) =>
    lookBacks.isLookingBack(job, upTo, runtime.limits.lookBackSteps);
  const { workspaceId, conversationId, runId, attempt } = job;
  const turns = deviceTurns({
    database,
    workspaceId,
    reader,
    claim: { conversationId, runId, claim: -attempt },
    isHeld: async (records) =>
      (await records.runs.hold(conversationId)) !== undefined && (await isDue(records)),
  });
  await look({ runtime, reader, job, signal, inRecords, isDue, turns });
  // A worker that has to let go leaves it to the next one.
  if (!signal.aborted) {
    await inRecords(async (records) => {
      await records.lookBacks.endLookBack(job);
      await turns.end(records);
    });
  }
}

type IsDue = (records: WorkspaceRecords) => Promise<boolean>;
type InRecords = <T>(work: (records: WorkspaceRecords) => Promise<T>) => Promise<T>;

interface Looking {
  runtime: Runtime;
  reader: Reader;
  job: LookBack;
  signal: AbortSignal;
  inRecords: InRecords;
  /** Whether this worker still has it and nothing was added to the thread since it began. */
  isDue: IsDue;
  turns: ReturnType<typeof deviceTurns>;
}

async function look(looking: Looking) {
  const { job, signal, inRecords, isDue, turns } = looking;
  const loads: Array<UsedSkill> = [];
  const looked: Array<ModelMessage> = [{ role: "user", content: LOOK_BACK_PROMPT }];

  for (let request = 1; request <= LOOK_BACK_REQUESTS && !signal.aborted; request += 1) {
    const work = await findWork(looking);
    if (!work) {
      return;
    }
    const context = contextOf(looking, work, loads);
    const outcome = await ask(looking, work, context, looked);
    // The next request to a plan that has just refused could cost its person money.
    if (outcome.kind !== "done" || turns.isRefused()) {
      return;
    }
    const isLast = (outcome.isAnswer && !turns.openOn()) || request === LOOK_BACK_REQUESTS;
    const results = await learn(looking, context, openCalls(outcome.messages));
    if (isLast) {
      await inRecords(async (records) => {
        if ((await records.runs.hold(job.conversationId)) && (await isDue(records))) {
          await records.lookBacks.markLookedBack(job.conversationId);
        }
      });
      return;
    }
    looked.push(...paired(outcome.messages, results));
  }
}

type Work = NonNullable<Awaited<ReturnType<typeof findWork>>>;

/** The thread and the model for one request. Null when there is nothing more to look back at. */
async function findWork({ runtime, reader, job, inRecords, isDue, turns }: Looking) {
  const { workspaceId, conversationId, runId } = job;
  const { thread, personId } = await inRecords(async ({ threads, agents }) => ({
    thread: await threads.thread(conversationId),
    personId: (await agents.agentOf(runId))?.forId,
  }));
  if (!thread || !personId) {
    return null;
  }
  const found = await findPlace(runtime, reader, workspaceId, thread.model, {
    personId,
    privateTo: thread.privateTo,
    isKept: true,
  });
  const last = await inRecords(async (records) => {
    const { runs, agents, events, members, actors, runSkills, threads, toolRules } = records;
    const agent = await agents.agentOf(runId);
    if (!agent || !(await isDue(records))) {
      return null;
    }
    const allowed = {
      saved: await toolRules.of(thread.agent.id),
      place: await placeOf(records, reader, { conversationId, routineId: null }),
    };
    if (
      LEARNS_WITH.every(
        (tool) => ruleOf(runtime.tools, allowed.saved, tool, allowed.place) !== "on",
      )
    ) {
      return null;
    }
    const saved = await events.list(conversationId);
    const work = await runs.workOf(runId, saved.at(-1)?.position ?? 0);
    return {
      agent,
      saved,
      clock: await members.clockOf(work.personId),
      allowed,
      names: await actors.names(namedIn(saved)),
      skills: await runSkills.ofRun(runId),
      picked: (await threads.thread(conversationId))?.model,
    };
  });
  if (!last?.picked || "refusal" in found) {
    return null;
  }
  const model = "model" in found.ask ? found.ask : turns.ask(found.ask, () => ASIDE);
  // Someone chose another model meanwhile.
  return modelKey(last.picked) === modelKey(model.picked)
    ? { ...last, thread, personId, model, onDevice: !("model" in found.ask) }
    : null;
}

const contextOf = (
  { runtime, reader, job, signal }: Looking,
  { thread, skills }: Work,
  loads: Array<UsedSkill>,
): RunContext => ({
  runtime,
  reader,
  job,
  agentId: thread.agent.id,
  skills,
  loads,
  serverSkills: [],
  serverAccess: new Map(),
  readsPictures: false,
  onDevice: false,
  signal,
});

/** One request to the model, with what it cost. */
async function ask(
  { runtime, job, signal, inRecords, isDue }: Looking,
  { thread, personId, agent, saved, names, skills, clock, allowed, model, onDevice }: Work,
  context: RunContext,
  looked: Array<ModelMessage>,
) {
  const { conversationId, runId } = job;
  const kept = withoutOldReasoning(saved, { runId, model: model.picked });
  const lost = new AbortController();
  const outcome = await requestModel<ThreadModel>({
    ask: model,
    instructions: instructionsFor(agent, skills, {
      isShared: thread.shared,
      harness: null,
      wasOnDevice: hasMacCalls(saved),
      // As in the run, because a provider reads what it has cached for less.
      clock: { now: agent.beganAt.toISOString(), ...clock },
      computerIn: runtime.computers && conversationId,
      connected: [],
    }).text,
    messages: [
      ...messagesWithin(kept, names, thread.shared, {
        contextWindow: model.contextWindow,
        threadId: null,
        onDevice: false,
      }),
      ...looked,
    ],
    tools: whileLookingBack(toolsFor(context, allowed, [], []), onDevice),
    signal: AbortSignal.any([signal, lost.signal]),
    onProgress: async () => {
      if (!(await inRecords(isDue))) {
        lost.abort();
      }
    },
  });
  const { spent } = "spent" in outcome ? outcome : {};
  if (spent && "connectionId" in spent && "provider" in model) {
    const spender = { personId, agentId: thread.agent.id, provider: model.provider };
    await inRecords(({ models }) => models.addUsage(spender, spent));
  }
  return outcome;
}

/**
 * Makes the calls of one answer. What the agent learned is saved together with the mark that the
 * thread was looked at, and only while there is none. So a second worker with the same job, or one
 * that comes back, changes nothing.
 */
async function learn(
  { job, inRecords, isDue }: Looking,
  context: RunContext,
  calls: ReturnType<typeof openCalls>,
) {
  const results = [];
  for (const { toolCallId, toolName: tool, input } of calls) {
    const write = LOOK_BACK_TOOLS.has(tool) ? prepareWrite(context, tool, input) : null;
    const output = await inRecords(async (records) => {
      const run = await records.runs.hold(job.conversationId);
      if (!run || write?.kind !== "write" || !write.card || !write.run) {
        return REFUSED;
      }
      const call = { ...context, records, run, step: 0, call: results.length + 1, toolCallId };
      return (await isDue(records)) &&
        // It is no work of a routine, also in the thread of one.
        (await ruleFor(call, tool, write, { routineId: null })).rule === "on"
        ? (await write.run(call)).output
        : REFUSED;
    });
    results.push({ step: 0, toolCallId, tool, output, waitsFor: null });
  }
  return results;
}

import { MAC, modelKey } from "@company/shared";
import type { ThreadModel } from "@company/shared";
import type { ModelMessage, ToolSet } from "ai";
import { newestShown } from "../agents/notes.rules.ts";
import { serverAccess } from "../connections/access.service.ts";
import { toolsAtStart } from "../connections/connected-tools.service.ts";
import { dropAllowed, settleMacCalls } from "../devices/calls.service.ts";
import { isOnDevice } from "../devices/devices.rules.ts";
import { ASIDE } from "../devices/turns.service.ts";
import type { Session } from "../devices/turns.service.ts";
import { findPlace } from "../models/open-model.service.ts";
import { requestModel } from "../models/request.client.ts";
import { skillNotes } from "../skills/loaded-skill.text.ts";
import type { ServerAccess } from "../skills/loaded-skill.text.ts";
import { settingOf, toolsFor } from "../tools/registry.ts";
import { placeOf } from "./calls.service.ts";
import { SUMMARY_INSTRUCTIONS, summaryPrompt } from "./compaction.text.ts";
import type { Placed } from "./context.rules.ts";
import { settleCalls } from "./dispatch.service.ts";
import { hasMacCalls, sessionOf } from "./history.rules.ts";
import { LAST_STEP } from "./history.text.ts";
import { connectedLines, instructionsFor } from "./instructions.text.ts";
import { asReader, finish, pause } from "./outcome.service.ts";
import type { Ask, Asked, Work } from "./outcome.service.ts";
import { isWaitingForPerson, reasonToPause, stepsSinceContinue } from "./pause.rules.ts";
import { newPictures } from "./pictures.rules.ts";
import { pictureFor } from "./pictures.service.ts";
import { namedIn } from "./runs.schemas.ts";
import type { Draft, OfRun } from "./runs.schemas.ts";
import { historyFor } from "./step.rules.ts";

/** The thread and its agent, with the calls that are still open. Null once the run is lost. */
const readRun = (work: Work) =>
  asReader(work, async (records) => {
    const { claim } = work;
    const { runId } = work.job;
    const { agents, threads, events, requests } = records;
    const agent = await agents.agentOf(runId);
    const thread = await threads.thread(claim.conversationId);
    // Whoever asked may have lost the thread meanwhile, and the run with it.
    if (!agent || !thread) {
      return null;
    }
    const device = isOnDevice(thread.model) ? thread.model : null;
    return {
      thread,
      agent,
      agentId: thread.agent.id,
      harness: device?.harness ?? null,
      deviceId: device?.deviceId ?? null,
      connected: await toolsAtStart(records, claim, agent),
      open: {
        pending: await events.pending(runId),
        due: await requests.due(claim.conversationId),
        onMac: await requests.onMac(claim.conversationId),
      },
    };
  });
type Begun = NonNullable<Awaited<ReturnType<typeof readRun>>>;

/** Handles the calls that are still open. Returns false when the run does not go on here. */
async function settleOpen(work: Work, begun: Begun): Promise<boolean> {
  const { claim } = work;
  const { agent, agentId, harness, deviceId, open, connected } = begun;
  if (open.onMac.some((card) => card.input.deviceId !== deviceId)) {
    // Nobody can make them again where the thread goes on.
    await asReader(work, async (records) => {
      await records.runs.hold(claim.conversationId);
      if (await records.claims.holds(claim)) {
        await dropAllowed(records, claim, { unless: deviceId });
      }
    });
  }
  // Runhall's go first, because a harness can wait for them before it goes on to its own.
  const onMac = open.pending.filter(({ toolName }) => toolName === MAC);
  const pending = open.pending.filter(({ toolName }) => toolName !== MAC);
  if (pending.length > 0 || open.due.length > 0) {
    const context = {
      ...work,
      agentId,
      version: agent.version,
      skills: [],
      loads: null,
      serverSkills: [],
      serverAccess: new Map(),
      readsPictures: true,
      onDevice: harness !== null,
    };
    // The model was offered these tools when it made the calls, even if it has changed since.
    const calls = { pending, due: open.due };
    if (!(await settleCalls(context, calls, connected.tools, work.turns.passOn))) {
      return false;
    }
  }
  return onMac.length === 0 || settleMacCalls({ ...work, agentId, deviceId }, onMac);
}

/**
 * The model for the next request. A turn under way still has steps to read when its device no longer
 * offers the model. The API gives a device no other turn on that one. Its person can have picked
 * another model since.
 */
function findModel({ runtime, job, reader, turns }: Work, { thread, agent }: Begun) {
  const openOn = turns.openOn();
  return openOn && thread.model && modelKey(openOn.picked) === modelKey(thread.model)
    ? { ask: openOn }
    : findPlace(runtime, reader, job.workspaceId, thread.model, {
        personId: agent.forId,
        privateTo: thread.privateTo,
        isKept: true,
      });
}

/**
 * The last look before the request, so that nothing more goes out after Stop, without access or to a
 * model that was removed. Null once the run is lost.
 */
const lookAgain = (work: Work, { agent, agentId }: Begun) =>
  asReader(work, async (records) => {
    const { claim, reader } = work;
    const { runId } = work.job;
    const { runs, claims, notes, events, members, threads, actors, requests, toolRules } = records;
    // Before the events, so that a note cleared in between shows below.
    const noteVersion = await notes.noteVersion(runId);
    const saved = await events.list(claim.conversationId, { personId: agent.forId });
    // After the events, so that a message never counts without the hand-off it came with.
    const handOffs = await claims.handOffsOf(claim);
    if (handOffs === null) {
      return null;
    }
    const seen = saved.at(-1)?.position ?? 0;
    return {
      handOffs,
      seen,
      clock: await members.clockOf((await runs.workOf(runId, seen)).personId),
      picked: (await threads.thread(claim.conversationId))?.model,
      saved,
      noteVersion,
      // Someone can allow a call after the ones above were settled.
      isCallDue: (await requests.due(claim.conversationId)).length > 0,
      note: await notes.noteOf(runId),
      allowed: {
        saved: await toolRules.of(agentId),
        // For what is switched off. Whether a call asks is looked up when it is made.
        place: await placeOf(records, reader, {
          conversationId: claim.conversationId,
          routineId: null,
        }),
      },
      // Where several people write, the model has to know who said what.
      names: await actors.names(namedIn(saved)),
      // After the events, so that a skill someone just started is among them.
      skills: await records.runSkills.ofRun(runId),
    };
  });
type LastLook = NonNullable<Awaited<ReturnType<typeof lookAgain>>>;

/** What is left of the connected tools and their skills without those that are switched off. */
function switchedOn({ connected }: Begun, isOn: (tool: string) => boolean) {
  const tools = connected.tools.filter((tool) => isOn(tool.alias));
  const active = new Set(tools.map((tool) => tool.serverId));
  return {
    tools,
    serverSkills: connected.skills.filter((skill) => active.has(skill.serverId)),
    serverAccess: serverAccess(
      connected.accounts,
      tools.map((tool) => tool.server),
    ),
  };
}

/**
 * Says what the skills in the messages of the run need and do not have. A slash command can arrive
 * before the first step has pinned the accounts.
 */
function addNeeds(own: Array<OfRun>, access: ServerAccess, isPublic: boolean) {
  for (const { event } of own) {
    if ("skills" in event.content) {
      for (const skill of event.content.skills) {
        const notes = skillNotes(skill.requires, access, isPublic);
        if (notes.length) {
          skill.text += "\n" + notes.join(" ");
        }
      }
    }
  }
}

interface Request {
  instructions: string;
  messages: Array<ModelMessage>;
  tools?: ToolSet;
}

const summaryRequest = (older: Array<Placed>, contextWindow: number | null): Request => ({
  instructions: SUMMARY_INSTRUCTIONS,
  messages: [{ role: "user", content: summaryPrompt(older, contextWindow) }],
});

/** Asks the model while the run is still held, and shows people what it writes. */
async function askModel(
  work: Work,
  { ask, onDevice, toSummarize }: Asked,
  mayBeEmpty: boolean,
  request: Request,
) {
  const lost = new AbortController();
  let draft: Draft = { text: "", lookups: [], doing: null, command: null };
  const outcome = await requestModel<ThreadModel>({
    ask,
    mayBeEmpty,
    signal: AbortSignal.any([work.signal, lost.signal]),
    onProgress: async ({ lookups, text }) => {
      const reply = { lookups, text: text || (onDevice ? work.turns.draft() : "") };
      const isEmpty = !reply.text && lookups.length === 0;
      draft = toSummarize
        ? { text: "", lookups: [], doing: "summarizing", command: null }
        : { ...reply, doing: work.tries > 0 && isEmpty ? "retrying" : null, command: null };
      if (!(await asReader(work, ({ claims }) => claims.saveDraft(work.claim, draft)))) {
        lost.abort();
      }
    },
    ...request,
  });
  return { outcome, draft };
}

/** A run that may make its next request. */
interface Ready {
  begun: Begun;
  last: LastLook;
  /** What happened in this run. */
  own: Array<OfRun>;
  ask: Ask;
}

/** What a turn on a device begins with. */
function sessionFor(
  work: Work,
  { begun, last, own, ask }: Ready,
  { toSummarize, isLast }: Pick<Asked, "toSummarize" | "isLast">,
): Session {
  const { saved, note, seen } = last;
  // Without tools of Runhall, the harness has none of its own either.
  const hasTools = !toSummarize && !isLast;
  const showsPictures = ask.readsPictures && !toSummarize && !work.withoutPicture;
  const revision = note?.revision ?? null;
  return {
    own: hasTools,
    from: hasTools && work.tries === 0 ? sessionOf(saved, work.claim, ask.picked, revision) : null,
    pictures: showsPictures ? newPictures(own, begun.harness !== null) : [],
    read: { seen, note: newestShown(saved, revision) },
  };
}

const instructionsOf = (
  { runtime, claim, now }: Work,
  { begun: { agent, thread, harness, connected }, last }: Ready,
  { tools, serverSkills }: ReturnType<typeof switchedOn>,
) =>
  instructionsFor(agent, last.skills, {
    isShared: thread.shared,
    harness,
    wasOnDevice: harness === null && hasMacCalls(last.saved),
    clock: { now, ...last.clock },
    computerIn: runtime.computers && claim.conversationId,
    connected: connectedLines({
      hasTools: tools.length > 0,
      serverSkills,
      unavailable: connected.unavailable,
    }),
  });

/** Makes the request for a step or a summary. `begins` gets what a turn on a device begins with. */
async function makeRequest(
  work: Work,
  ready: Ready,
  begins: (session: Session) => void,
): Promise<boolean> {
  const { runtime, job, reader, claim, turns } = work;
  const { begun, last, own, ask } = ready;
  const { thread, agent, agentId } = begun;
  const { note, skills, allowed } = last;
  const { contextWindow, readsPictures } = ask;
  const onDevice = begun.harness !== null;
  const isOn = (tool: string) =>
    settingOf(runtime.tools, allowed.saved.rules, tool)?.rule !== "off";
  const active = switchedOn(begun, isOn);
  addNeeds(own, active.serverAccess, "agentId" in reader);
  const { messages, older, isFull } = historyFor(last.saved, {
    runId: job.runId,
    picked: ask.picked,
    contextWindow,
    onDevice,
    names: last.names,
    isShared: thread.shared,
    threadId: isOn("read_thread") ? claim.conversationId : null,
    note: note ? { person: agent.person, text: note.text } : null,
  });
  const isLong = older !== null && (work.isTooLong || isFull);
  const isAtLimit = stepsSinceContinue(own) === runtime.limits.steps - 1;
  const isBehind = (isLong || isAtLimit) && (await turns.isBehind(work.signal));
  if (turns.takeClosed()) {
    return true;
  }
  const toSummarize = isLong && !isBehind ? older : null;
  const isLast = isAtLimit && !isBehind;
  const session = sessionFor(work, ready, { toSummarize, isLast });
  begins(session);

  const { version, text: instructions } = instructionsOf(work, ready, active);
  const { pictures } = session;
  const picture = onDevice
    ? null
    : await pictureFor(
        runtime.database,
        reader,
        job.workspaceId,
        pictures,
        own.at(-1)?.position ?? 0,
      );
  if (picture) {
    messages.push(picture);
  }
  // No lock is held over a request, so what this one says about the note may be cleared by now.
  if ((await asReader(work, ({ notes }) => notes.noteVersion(job.runId))) !== last.noteVersion) {
    return true;
  }
  const forStep = (): Request => {
    if (isLast) {
      return { instructions, messages: [...messages, { role: "user", content: LAST_STEP }] };
    }
    const context = { ...work, ...active, agentId, readsPictures, onDevice, skills, loads: null };
    const tools = toolsFor(context, allowed, begun.connected.tools, active.tools);
    return { instructions, messages, tools };
  };
  const asked: Asked = {
    ask,
    onDevice,
    agentId,
    personId: agent.forId,
    older,
    toSummarize,
    isLast,
    hasPictures: pictures.length > 0,
    session,
    instructions: version,
  };
  const answer = await askModel(
    work,
    asked,
    onDevice && !toSummarize && isWaitingForPerson(own),
    toSummarize ? summaryRequest(toSummarize.older, contextWindow) : forStep(),
  );
  return finish(work, asked, answer);
}

/** Makes one model request, for a step or for a summary. Returns whether there is more to do. */
export async function nextRequest(work: Work): Promise<boolean> {
  const { runtime, job, claim, turns } = work;
  const begun = await readRun(work);
  if (!begun || !(await settleOpen(work, begun))) {
    return false;
  }
  if (turns.isRefused()) {
    return pause(work, null);
  }
  const found = await findModel(work, begun);
  if ("refusal" in found) {
    return pause(work, found.refusal);
  }
  let session = ASIDE;
  const ask = "model" in found.ask ? found.ask : turns.ask(found.ask, () => session);
  const last = await lookAgain(work, begun);
  if (!last) {
    return false;
  }
  if (last.isCallDue || !last.picked || modelKey(last.picked) !== modelKey(ask.picked)) {
    return true;
  }
  const own = last.saved.filter((row) => row.runId === job.runId);
  const reason = reasonToPause(
    own,
    { claim: claim.claim, handOffs: last.handOffs },
    runtime.limits.steps,
  );
  return reason
    ? pause(work, reason)
    : makeRequest(work, { begun, last, own, ask }, (begins) => {
        session = begins;
      });
}

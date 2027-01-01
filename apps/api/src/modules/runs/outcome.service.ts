import { setTimeout as sleep } from "node:timers/promises";
import type { PauseReason, ThreadModel } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { Delivery } from "../../platform/queue.ts";
import type { Address } from "../computers/computers.schemas.ts";
import { dropAllowed } from "../devices/calls.service.ts";
import type { Session } from "../devices/turns.rules.ts";
import type { deviceTurns } from "../devices/turns.service.ts";
import { TICK_MS } from "../models/request.client.ts";
import type { ModelInUse, requestModel, Spent } from "../models/request.client.ts";
import type { Claim } from "./claims.repository.ts";
import type { findOlder } from "./compaction.text.ts";
import { LONGEST_WAIT_MS } from "./limits.rules.ts";
import type { Draft } from "./runs.schemas.ts";
import { transition } from "./tasks.service.ts";

type Turns = ReturnType<typeof deviceTurns>;

/** One worker with the claim of a run. */
export interface Work {
  runtime: Runtime;
  job: Delivery;
  reader: Reader;
  claim: Claim;
  signal: AbortSignal;
  /** When it began. The model hears this time in all its steps. */
  now: string;
  /** How often the next step has failed. */
  tries: number;
  /** Whether the endpoint refused the next step because of its length. */
  isTooLong: boolean;
  withoutPicture: boolean;
  mouse: { computer: Address | null };
  turns: Turns;
}

/**
 * Every transaction enters as whoever reads in the thread. With a private agent that is its
 * person, so nothing works once they left or lost the agent. A public agent works as itself, so a
 * run goes on when whoever began it has left.
 */
export const asReader = <T>(
  { runtime: { database }, job, reader }: Pick<Work, "runtime" | "job" | "reader">,
  work: (records: WorkspaceRecords) => Promise<T>,
) => enterAs(database, job.workspaceId, reader, ({ records }) => work(records));

/**
 * Pauses for this reason, or for the plan or key of the person when that does not work now. Without a
 * reason only for the latter. Returns true when the run goes on, because an allowed call has to run first
 * or the person tried again meanwhile.
 */
export function pause(work: Work, reason: PauseReason | null, isCutOff = false) {
  const { job, claim, turns } = work;
  return asReader(work, async (records) => {
    await records.turns.holdTree(job.conversationId);
    await records.runs.hold(job.conversationId);
    const why = (await turns.readRefusal(records)) ?? reason;
    if (!why) {
      return true;
    }
    const outcome = await transition(
      records,
      job.conversationId,
      () => records.claims.pause(claim, why, isCutOff),
      (it) => it === "paused",
    );
    if (outcome !== "lost") {
      await saveCost(work, records);
    }
    if (outcome === "paused") {
      await turns.end(records);
    }
    return outcome === "due";
  });
}

/** Saves what an answer on a device cost that no step says. Needs the lock on the run. */
async function saveCost({ turns, claim }: Work, { claims }: WorkspaceRecords) {
  const cost = turns.takeCost();
  if (cost) {
    await claims.saveCost(claim, { ...cost, cost: null, milliseconds: 0, claim: claim.claim });
  }
}

/** Waits longer after each try. Returns false when there is nothing to come back to. */
async function waitToRetry(
  work: Work,
  draft: Draft,
  { after, isCutOff }: { after: number; isCutOff: boolean },
): Promise<boolean> {
  const { runtime, claim, signal } = work;
  const wait = Math.max(runtime.limits.retries[work.tries] ?? Infinity, after);
  if (wait > LONGEST_WAIT_MS) {
    return pause(work, "model_failed", isCutOff);
  }
  work.tries += 1;
  const until = Date.now() + wait;
  let isHeld = await asReader(work, ({ claims }) =>
    claims.saveDraft(claim, { ...draft, doing: "retrying" }, isCutOff),
  );
  while (isHeld && !signal.aborted && Date.now() < until) {
    await sleep(Math.min(TICK_MS, until - Date.now()), undefined, { signal }).catch(
      () => undefined,
    );
    isHeld = await asReader(work, ({ claims }) => claims.holds(claim));
  }
  return isHeld;
}

/** A model of the workspace or on a device. */
export type Ask = ModelInUse | ReturnType<Turns["ask"]>;

/** What a request was about, for what comes of it. */
export interface Asked {
  ask: Ask;
  onDevice: boolean;
  agentId: string;
  /** The person whose words began the run. */
  personId: string;
  /** What a summary can replace, also when this request is not for one. */
  older: ReturnType<typeof findOlder>;
  /** Null when it is for a step. */
  toSummarize: ReturnType<typeof findOlder>;
  /** Whether the step is the last one that the run may take. */
  isLast: boolean;
  hasPictures: boolean;
  session: Session;
  /** The version of the instructions. */
  instructions: number;
}

type Outcome = Awaited<ReturnType<typeof requestModel<ThreadModel>>>;
type Done = Extract<Outcome, { kind: "done" }>;

/** Nothing on a device costs the workspace anything. */
async function addUsage(
  { models }: WorkspaceRecords,
  { ask, personId, agentId }: Asked,
  spent: Spent,
) {
  if ("provider" in ask && "connectionId" in spent) {
    await models.addUsage({ personId, agentId, provider: ask.provider }, spent);
  }
}

/** Saves what came of a request. Returns whether there is more to do. */
export async function finish(
  work: Work,
  asked: Asked,
  { outcome, draft }: { outcome: Outcome; draft: Draft },
): Promise<boolean> {
  if (work.turns.isWaiting()) {
    return false;
  }
  if (work.turns.takeClosed()) {
    return true;
  }
  if (outcome.kind !== "done") {
    return goOnWithout(work, asked, outcome, draft);
  }
  work.tries = 0;
  return asked.toSummarize
    ? saveSummary(work, asked, asked.toSummarize, outcome)
    : saveStep(work, asked, outcome);
}

/** The model gave nothing that counts. Returns whether the run tries again. */
async function goOnWithout(
  work: Work,
  asked: Asked,
  outcome: Exclude<Outcome, Done>,
  draft: Draft,
): Promise<boolean> {
  const { onDevice, older, toSummarize, hasPictures } = asked;
  if ((outcome.kind === "failed" || outcome.kind === "retry") && outcome.spent) {
    const { spent } = outcome;
    await asReader(work, (records) => addUsage(records, asked, spent));
  }
  if (work.turns.isRefused() && outcome.kind !== "cancelled") {
    return pause(work, null);
  }
  switch (outcome.kind) {
    case "cancelled":
      return false;
    case "failed":
      return pause(work, "model_failed", outcome.isCutOff && !onDevice);
    case "retry":
      return waitToRetry(work, draft, { after: outcome.after, isCutOff: !onDevice });
    case "too_long":
      if (hasPictures && !older) {
        work.withoutPicture = true;
        return true;
      }
      if (toSummarize || !older) {
        return pause(work, "too_long");
      }
      work.isTooLong = true;
      return true;
  }
}

function saveSummary(
  work: Work,
  asked: Asked,
  { upTo }: NonNullable<Asked["toSummarize"]>,
  { text, spent }: Done,
): Promise<boolean> {
  const { claim } = work;
  const summary = { ...spent, text, upTo, claim: claim.claim };
  return asReader(work, async (records) => {
    const isSaved = await records.claims.saveSummary(claim, summary);
    if (isSaved) {
      await addUsage(records, asked, spent);
    }
    return isSaved;
  });
}

async function saveStep(work: Work, asked: Asked, outcome: Done): Promise<boolean> {
  const { runtime, job, claim, turns } = work;
  const { onDevice, isLast, session, agentId, personId } = asked;
  const { spent } = outcome;
  // A step on a device can come before another one without calling anything.
  const isAnswer = outcome.isAnswer && !(onDevice && turns.openOn());
  work.isTooLong = false;
  work.withoutPicture = false;
  const step = {
    ...("deviceId" in spent ? { ...spent, session: turns.session() } : spent),
    messages: outcome.messages,
    instructions: asked.instructions,
    ...("deviceId" in spent ? turns.read() : session.read),
    claim: claim.claim,
  };
  const isMore = await asReader(work, async (records) => {
    const key = { agentId, userId: personId };
    const more = await transition(
      records,
      job.conversationId,
      () => records.claims.saveStep(claim, step, isAnswer && !isLast, key),
      (next) => next === false,
    );
    if (more === false) {
      await dropAllowed(records, claim);
      await records.lookBacks.lookBackLater(job, runtime.limits);
    }
    // Other threads of this person and agent share the usage row. Take it last.
    if (more !== null) {
      await saveCost(work, records);
      await addUsage(records, asked, spent);
    }
    return more ?? false;
  });
  if (isMore) {
    await turns.passOn();
  }
  return isMore;
}

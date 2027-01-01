import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MAC, macCall } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { Job } from "../../platform/queue.ts";
import type { Claim } from "../runs/claims.repository.ts";
import type { RunKey } from "../runs/events.repository.ts";
import { looksSame, macCard, macResultOf } from "./call-card.rules.ts";
import type { MacAsk, MacResult } from "./calls.schemas.ts";
import {
  FILE_CHANGED,
  MAC_NOT_TOLD,
  MAC_STOPPED,
  MAC_UNKNOWN,
  macDecided,
  macWaiting,
  NOT_REPEATED,
} from "./calls.text.ts";
import type { Word } from "./turns.rules.ts";
import type { deviceTurns } from "./turns.service.ts";

type Pending = Awaited<ReturnType<WorkspaceRecords["events"]["pending"]>>[number];
type MacCard = Awaited<ReturnType<WorkspaceRecords["requests"]["onMac"]>>[number];
type Result = Pick<MacResult, "status" | "text">;
type Asks = Extract<Word, { kind: "asks" }>;

interface Settling {
  runtime: Runtime;
  reader: Reader;
  job: Job;
  claim: Claim;
  signal: AbortSignal;
  agentId: string;
  /** Null once the person disconnected it. */
  deviceId: string | null;
  turns: ReturnType<typeof deviceTurns>;
}

/** What the mark of an allowed card says about the call that used it. */
const markOf = ({ step, toolCallId }: Pick<Pending, "step" | "toolCallId">) => ({
  step,
  toolCallId,
});

/** The allowed cards without a result, each with the mark of the call that used it, if one has. */
async function allowedCards({ requests, events }: WorkspaceRecords, conversationId: string) {
  const cards = [];
  for (const card of await requests.onMac(conversationId)) {
    if (card.state === "allowed") {
      cards.push({ ...card, used: (await events.sent(conversationId, card))?.detail ?? null });
    }
  }
  return cards;
}

/** The card that allowed this call. */
const cardFor = async (records: WorkspaceRecords, conversationId: string, call: Pending) =>
  (await allowedCards(records, conversationId)).find(({ used }) =>
    isDeepStrictEqual(used, markOf(call)),
  );

/** Ends an allowed card. Words alone say that no call has used it. */
async function endCard(
  { events, requests }: WorkspaceRecords,
  key: RunKey,
  { id: requestId, step, call, toolCallId, decidedBy: by }: MacCard,
  output: MacResult | string,
) {
  const status = typeof output === "string" ? "not_run" : output.status;
  if (!by || !(await requests.finish(requestId, output, status === "done"))) {
    throw new Error("An allowed call was handled twice");
  }
  const hasRun = status !== "not_run";
  const content = { requestId, step, call, toolCallId, tool: MAC, by, hasRun, output };
  await events.append(key, { kind: "made", content });
}

/** Saves what became of a call, and the same on the card that allowed it. Needs `hold`. */
async function endCall(records: WorkspaceRecords, key: RunKey, call: Pending, result: Result) {
  const { step, toolCallId, input } = call;
  const output = macResultOf(macCall.parse(input), result);
  await records.events.append(key, {
    kind: "result",
    content: { step, toolCallId, tool: MAC, output, waitsFor: null },
  });
  const card = await cardFor(records, key.conversationId, call);
  if (card) {
    await endCard(records, key, card, output);
  }
}

/**
 * Ends what someone allowed and no call has used. `unless` is the device that can still do its own.
 * Needs `hold`.
 */
export async function dropAllowed(
  records: WorkspaceRecords,
  key: RunKey,
  { text = NOT_REPEATED, unless = null }: { text?: string; unless?: string | null } = {},
) {
  for (const card of await allowedCards(records, key.conversationId)) {
    if (!card.used && card.input.deviceId !== unless) {
      await endCard(records, key, card, text);
    }
  }
}

/**
 * The thread leaves the device. Nothing that its cards show can run any more, also what someone allowed
 * and no call has used. Needs `hold`.
 */
export async function leaveDevice(records: WorkspaceRecords, key: RunKey) {
  for (const { id, ...card } of await records.requests.close(key.conversationId, "mac")) {
    const content = { requestId: id, ...card, because: "device_changed" as const };
    await records.events.append(key, { kind: "closed", content });
  }
  await dropAllowed(records, key);
}

/**
 * Nobody hears any more what becomes of the calls of a run that someone stops. What the device had
 * said before still counts, also when no worker has read it. Needs `hold`.
 */
export async function stopMacCalls(records: WorkspaceRecords, key: RunKey, text: string) {
  const { events, threads, turns } = records;
  const calls = (await events.pending(key.runId)).filter(({ toolName }) => toolName === MAC);
  const privateTo = calls.length > 0 && (await threads.thread(key.conversationId))?.privateTo;
  const parts = privateTo ? await records.actingAs(privateTo, () => turns.left(key)) : [];
  const done = new Map(parts.flatMap((it) => (it.kind === "did" ? [[it.callId, it]] : [])));
  for (const call of calls) {
    const unknown = { status: "unknown" as const, text: MAC_STOPPED };
    await endCall(records, key, call, done.get(call.toolCallId) ?? unknown);
  }
  await dropAllowed(records, key, { text });
}

/**
 * Answers whether a call may run. It may once for each time that someone allowed exactly this call in
 * the same folder and for the file as it was then. The mark comes before the computer hears of it, so
 * a call whose end nobody saw is never made again. Returns whether the call has its result.
 */
async function answer(
  records: WorkspaceRecords,
  { claim, job, agentId, deviceId, turns }: Settling,
  pending: Pending,
  { sha, stamp, folder }: Asks,
): Promise<boolean> {
  const { events, requests, threads, devices } = records;
  const { conversationId } = claim;
  const { step, call, toolCallId, input, seen } = pending;
  // A worker that was lost can have said yes already.
  if (deviceId === null || (await cardFor(records, conversationId, pending))) {
    return false;
  }
  const asked = macCall.parse(input);
  const refuse = (message: string) =>
    turns.decide(records, toolCallId, { isAllowed: false, message });

  const isSame = (card: MacCard) =>
    card.input.tool === asked.tool && card.input.sha === sha && card.input.deviceId === deviceId;

  const unused = (await allowedCards(records, conversationId)).filter(
    ({ used, input: { deviceId: on } }) => !used && on === deviceId,
  );
  const allowed = unused.find(isSame);
  if (allowed?.input.stamp === stamp) {
    if (await turns.decide(records, toolCallId, { isAllowed: true, message: "" })) {
      const card = { step: allowed.step, toolCallId: allowed.toolCallId };
      await events.append(claim, { kind: "sent", content: { ...card, detail: markOf(pending) } });
    }
    return false;
  }
  // A patch also has lines around the change, so it is another one after the file changed.
  const outdated =
    allowed ??
    unused.find(
      (card) => card.input.stamp !== stamp && looksSame(card.input, { ...asked, folder }),
    );
  if (outdated) {
    const text = FILE_CHANGED;
    await endCard(records, claim, outdated, macResultOf(asked, { status: "not_run", text }));
  }
  const decided = await events.decidedSince(conversationId, seen);
  const cards = (await requests.onMac(conversationId, decided)).filter(isSame);
  const declined = cards.find(({ state }) => state === "declined" || state === "closed");
  let open: Pick<MacCard, "id" | "step" | "call"> | undefined = cards.find(
    ({ state }) => state === "open",
  );
  if (!open && declined) {
    const text = macDecided(declined);
    await endCall(records, claim, pending, { status: "not_run", text });
    await refuse(text);
    return true;
  }
  if (!open) {
    const personId = (await threads.thread(conversationId))?.privateTo;
    const device = personId && (await records.actingAs(personId, () => devices.find(deviceId)));
    if (!device) {
      return false;
    }
    open = { id: randomUUID(), step, call };
    await requests.open({
      ...open,
      conversationId,
      agentId,
      runId: job.runId,
      toolCallId,
      tool: MAC,
      kind: "approval",
      input: { ...asked, deviceId, sha, stamp, folder } satisfies MacAsk,
      ...macCard({ ...asked, folder }, `${device.threadsFolder}/${conversationId}`),
    });
    await threads.wake(conversationId);
  }
  const text = macWaiting(open, folder);
  const waitsFor = { requestId: open.id, step: open.step, call: open.call, tool: MAC };
  await events.append(claim, {
    kind: "result",
    content: { step, toolCallId, tool: MAC, output: text, waitsFor },
  });
  await refuse(text);
  return true;
}

/**
 * Follows the calls that the harness made with tools of its own until each has a result. The harness
 * runs them in any order. Returns false once the run waits for its device, was stopped or changed hands.
 */
export async function settleMacCalls(context: Settling, calls: Array<Pending>): Promise<boolean> {
  const { runtime, reader, job, claim, signal, deviceId, turns } = context;
  const { conversationId } = claim;
  const left = new Map(calls.map((call) => [call.toolCallId, call]));
  const asked = new Set<string>();

  /** Returns null when the run is lost. */
  const underClaim = (work: (records: WorkspaceRecords) => Promise<boolean>) =>
    enterAs(
      runtime.database,
      job.workspaceId,
      reader,
      async ({ records }) => {
        const run = await records.runs.hold(conversationId);
        const isOurs =
          !signal.aborted &&
          run?.id === claim.runId &&
          run.claim === claim.claim &&
          run.status === "running";
        return isOurs ? work(records) : null;
      },
      "shared",
    );

  /** The turn is over or its computer is lost. Whatever may have run counts as unknown. */
  const endLeft = async (records: WorkspaceRecords) => {
    for (const call of left.values()) {
      const isSafe = asked.has(call.toolCallId) && !(await cardFor(records, conversationId, call));
      await endCall(
        records,
        claim,
        call,
        isSafe
          ? { status: "not_run", text: MAC_NOT_TOLD }
          : { status: "unknown", text: MAC_UNKNOWN },
      );
    }
    await records.tasks.notifyOfResults(conversationId);
  };

  while (left.size > 0) {
    const word = await turns.nextWord(signal);
    if (word === "lost") {
      return false;
    }
    if (word === "away" && deviceId !== null) {
      const outcome = await turns.letGo(deviceId, endLeft);
      if (outcome === "back") {
        continue;
      }
      if (outcome === "refused") {
        break;
      }
      return false;
    }
    if (!word || word === "away") {
      break;
    }
    const call = left.get(word.callId);
    if (!call) {
      continue;
    }
    const isDone = await underClaim(async (records) => {
      if (word.kind === "asks") {
        asked.add(word.callId);
        return answer(records, context, call, word);
      }
      await endCall(records, claim, call, word);
      return true;
    });
    if (isDone === null) {
      return false;
    }
    if (isDone) {
      left.delete(word.callId);
    }
  }

  const isOurs = await underClaim(async (records) => {
    await endLeft(records);
    return true;
  });
  return isOurs !== null;
}

import { requestContent } from "@company/shared";
import type { z } from "zod";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { connectedCall, unwrap } from "../connections/connected-tools.service.ts";
import { connectedResult } from "../connections/connected-tools.text.ts";
import { snapshot } from "../connections/connections.schemas.ts";
import type { Connected } from "../connections/connections.schemas.ts";
import { prepareWrite } from "../tools/registry.ts";
import type { Dispatch, Outside, RunContext, Sent, Write } from "../tools/tool.ts";
import { refuse, runDue, settle } from "./calls.service.ts";
import type { Answer, Due, Pending, Settled } from "./calls.service.ts";
import type { Claim } from "./claims.repository.ts";
import { noteWritten } from "./own-work.service.ts";
import { DIFFERS, UNKNOWN } from "./requests.text.ts";

type Settling = RunContext &
  Pick<Dispatch, "mouse"> & {
    version: number;
    agentId: string;
    claim: Claim;
  };

/** A call and an approved card have different receipts. Both share the dispatch boundary. */
type Item = (Pending & { kind: "pending" }) | (Due & { kind: "approved" });

/** One call on its way. */
interface Dispatched {
  context: Settling;
  item: Item;
  /** Whether it is the last one of its step. */
  isLast: boolean;
  connected: Connected | undefined;
  write: Write | Outside | null;
}

const unknown: Answer = { kind: "made", output: UNKNOWN, isDone: false, hasRun: true };
const NO_REPLY = { text: "", lookups: [], doing: null, command: null };

/** Says why the call cannot do anything, instead of a card too. */
const answering = (output: string): Write => ({
  kind: "write",
  exclusive: false,
  into: null,
  agentIds: [],
  savesAgent: false,
  card: async () => output,
  run: async () => ({ output, isDone: false }),
});

/** What the call does, with everything that it needs from outside before a transaction. */
async function prepare(
  context: Settling,
  item: Item,
  connected: Connected | undefined,
): Promise<Write | Outside | null> {
  const { claim, signal } = context;
  const { step, call, input } = item;
  const [tool, version] =
    item.kind === "approved"
      ? [item.tool, item.run.agentVersion]
      : [item.toolName, context.version];
  const planned = connected
    ? connectedCall(connected, input, claim, version)
    : prepareWrite(context, tool, input);
  const missing =
    planned?.kind === "write" && planned.bring
      ? await planned.bring({ ...context, step, call }).catch((error: unknown) => {
          // Nothing is done below once the run is lost.
          if (signal.aborted) {
            return null;
          }
          throw error;
        })
      : null;
  return missing === null ? planned : answering(missing);
}

const stateOf = ({ context: { job }, item }: Dispatched, { events }: WorkspaceRecords) =>
  events.callState(job.conversationId, item, item.kind === "approved");

/** The receipt of the call. Needs `hold`. */
async function save(
  { context: { job, claim }, item, isLast, connected, write }: Dispatched,
  records: WorkspaceRecords,
  answer: Settled | Answer,
  afterStop = false,
) {
  const { requests, events } = records;
  const { step, call, toolCallId, input } = item;
  // What a command or the browser did names nothing by its ID.
  if (answer.isDone && (connected || write?.kind === "write")) {
    await noteWritten({ records, job, step }, { connected, input, answer });
  }
  if (item.kind === "approved") {
    const { id: requestId, decidedBy: by, tool } = item;
    if (!by || answer.kind !== "made") {
      throw new Error("An allowed call needs an answer for its card");
    }
    const { output, isDone, hasRun } = answer;
    if (!(await requests.finish(requestId, output, isDone, afterStop))) {
      // Stop already wrote how the command that the run waited for ended.
      if (afterStop) {
        return;
      }
      throw new Error("An allowed call was handled twice");
    }
    const content = { requestId, step, call, toolCallId, tool, by, hasRun, output };
    await events.append(claim, { kind: "made", content });
    return;
  }
  const waitsFor = answer.kind === "result" ? answer.waitsFor : null;
  await events.append(claim, {
    kind: "result",
    content: { step, toolCallId, tool: item.toolName, output: answer.output, waitsFor },
  });
  if (isLast) {
    await records.tasks.notifyOfResults(job.conversationId);
  }
}

/** What the call says that it is about to send, and whether it still may. */
interface Mark {
  detail: z.core.util.JSONType;
  check: Parameters<Dispatch["markSent"]>[1];
}
/** `saved` when the call has its receipt. `lost` when the run was stopped or changed hands. */
type Settlement = "lost" | "saved" | "sent" | { write: Outside; sent: Sent | null };

async function settleHeld(
  dispatched: Dispatched,
  records: WorkspaceRecords,
  mark: Mark | undefined,
): Promise<Settlement> {
  const { context, item, write, connected } = dispatched;
  const { job, claim, signal } = context;
  const { step, call, toolCallId } = item;
  const run = await records.runs.holdBoth(
    job.conversationId,
    write?.kind === "write" ? write.into : null,
  );
  if (
    signal.aborted ||
    !run ||
    run.id !== job.runId ||
    run.claim !== claim.claim ||
    run.status !== "running"
  ) {
    return "lost";
  }
  const prior = await stateOf(dispatched, records);
  if (prior === "done") {
    return "saved";
  }
  if (prior === "sent") {
    if (write?.kind === "outside" && write.repeats) {
      return mark ? "sent" : { write, sent: await records.events.sent(job.conversationId, item) };
    }
    await save(dispatched, records, unknown);
    return "saved";
  }
  const entered = { ...context, records, run, step, call, toolCallId };
  const next =
    item.kind === "approved"
      ? await runDue(entered, item, write)
      : await settle(entered, item, write, connected);
  if (next.kind !== "outside") {
    await save(dispatched, records, next);
    return "saved";
  }
  if (!mark) {
    return { write: next, sent: null };
  }
  if (mark.check && !(await mark.check(entered))) {
    await save(dispatched, records, refuse(DIFFERS));
    return "saved";
  }
  if (signal.aborted) {
    return "lost";
  }
  await records.events.append(claim, {
    kind: "sent",
    content: { step, toolCallId, detail: mark.detail },
  });
  return "sent";
}

/**
 * Settles the call while nobody else changes its run. Checks again after the preparation, immediately
 * before committing `sent`. No network under this lock.
 */
const underClaim = (dispatched: Dispatched, mark?: Mark) => {
  const { runtime, reader, job } = dispatched.context;
  return enterAs(
    runtime.database,
    job.workspaceId,
    reader,
    ({ records }) => settleHeld(dispatched, records, mark),
    dispatched.write?.exclusive ? true : "shared",
  );
};

/**
 * Makes a call that acts outside, without any lock. `marked` is what became of its mark. There is no
 * answer when the run was lost before the call was sent.
 */
async function send(dispatched: Dispatched, { write, sent }: Exclude<Settlement, string>) {
  const { context, item } = dispatched;
  const { runtime, reader, job, claim, signal } = context;
  const { step, call, toolCallId } = item;
  let marked: Extract<Settlement, string> | undefined;
  let attempted = false;
  const answer = await write
    .send({
      ...context,
      step,
      call,
      toolCallId,
      sent,
      approved: item.kind === "approved" ? requestContent.parse(item.content) : null,
      show: (command) =>
        enterAs(runtime.database, job.workspaceId, reader, ({ records }) =>
          records.claims.saveDraft(claim, { ...NO_REPLY, command }),
        ),
      markSent: async (detail, check) => {
        if (attempted) {
          return false;
        }
        attempted = true;
        const result = await underClaim(dispatched, { detail, check });
        if (typeof result !== "string") {
          throw new Error("Missing send decision");
        }
        marked = result;
        return marked === "sent";
      },
    })
    .catch((error: unknown) => {
      if (marked === "sent" && !write.repeats) {
        return unknown;
      }
      if (signal.aborted) {
        return null;
      }
      throw error;
    });
  return { marked, answer };
}

/**
 * Saves what came back. A real answer can arrive after Stop or takeover. The first receipt wins under
 * the thread lock. Returns whether the run still goes on.
 */
function saveReply(
  dispatched: Dispatched,
  answer: NonNullable<Awaited<ReturnType<typeof send>>["answer"]>,
  hasRun: boolean,
): Promise<boolean> {
  const { context, item } = dispatched;
  const { runtime, reader, job, claim } = context;
  return enterAs(runtime.database, job.workspaceId, reader, async ({ records }) => {
    const run = await records.runs.hold(job.conversationId);
    const held =
      !!run && run.id === job.runId && run.claim === claim.claim && run.status === "running";
    if (run && (hasRun || held)) {
      const done = (await stateOf(dispatched, records)) === "done";
      // Only the original sender may follow Stop's unknown receipt with the actual reply.
      const late =
        done &&
        item.kind === "approved" &&
        run.status === "stopped" &&
        run.id === job.runId &&
        run.claim === claim.claim &&
        answer.output !== UNKNOWN &&
        connectedResult.safeParse(answer.output).data?.status !== "unknown";
      if (!done || late) {
        await save(dispatched, records, { ...answer, kind: "made", hasRun }, late);
        await records.claims.saveDraft(claim, NO_REPLY);
      }
    }
    return held;
  });
}

/** Returns false when the run was stopped or changed hands. */
async function settleOne(
  context: Settling,
  item: Item,
  isLast: boolean,
  connected: Connected | undefined,
): Promise<boolean> {
  const write = await prepare(context, item, connected);
  const dispatched = { context, item, isLast, connected, write };
  const action = await underClaim(dispatched);
  if (typeof action === "string") {
    return action === "saved";
  }
  const { marked, answer } = await send(dispatched, action);
  if (marked === "lost" || marked === "saved") {
    return marked === "saved";
  }
  return answer ? saveReply(dispatched, answer, marked === "sent" || action.sent !== null) : false;
}

/**
 * Finishes the calls of the last step, and then those that a person allowed since. `onSettled` runs
 * after each.
 */
export async function settleCalls(
  context: Settling,
  { pending, due }: { pending: Array<Pending>; due: Array<Due> },
  connected: Array<Connected>,
  onSettled: () => Promise<void>,
) {
  for (const original of [...pending, ...due]) {
    const approved = "id" in original;
    const tools =
      approved && original.run.connected ? snapshot.parse(original.run.connected).tools : connected;
    const call = approved
      ? { name: original.tool, input: original.input }
      : unwrap(original.toolName, original.input, tools);
    const item = approved
      ? { ...original, kind: "approved" as const }
      : { ...original, kind: "pending" as const, toolName: call.name, input: call.input };
    const found = tools.find((it) => it.alias === call.name);
    if (
      context.signal.aborted ||
      !(await settleOne(context, item, original === pending.at(-1), found))
    ) {
      return false;
    }
    await onSettled();
  }
  return true;
}

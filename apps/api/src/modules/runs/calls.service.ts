import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { requestContent } from "@company/shared";
import { z } from "zod";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import { connectedCall, unwrap } from "../connections/connected-tools.service.ts";
import { connectedResult } from "../connections/connected-tools.text.ts";
import { snapshot } from "../connections/connections.schemas.ts";
import type { Connected } from "../connections/connections.schemas.ts";
import { asksEachTime } from "../learning/look-back.text.ts";
import { prepareWrite, ruleOf } from "../tools/registry.ts";
import { routineOf, unavailable } from "../tools/tool.ts";
import type { Call, Card, Dispatch, Outside, Outcome, RunContext, Write } from "../tools/tool.ts";
import { defaultRule } from "../tools/tools.rules.ts";
import type { Place } from "../tools/tools.rules.ts";
import { isSamePlan } from "./approvals.rules.ts";
import { noteWritten } from "./own-work.service.ts";
import {
  asked,
  decidedMeanwhile,
  DIFFERS,
  SWITCHED_OFF,
  UNKNOWN,
  waiting,
} from "./requests.text.ts";
import type { Claim } from "./runs.repository.ts";

type Settling = RunContext &
  Pick<Dispatch, "mouse"> & {
    version: number;
    agentId: string;
    claim: Claim;
  };
type Pending = Awaited<ReturnType<WorkspaceRecords["events"]["pending"]>>[number];
type Due = Awaited<ReturnType<WorkspaceRecords["requests"]["due"]>>[number];

/**
 * What decides whether a call asks: the person of a private agent, the thread and those above it, and
 * the routine that it works for.
 */
export async function placeOf(
  { requests }: Pick<WorkspaceRecords, "requests">,
  reader: Reader,
  { conversationId, routineId }: { conversationId: string; routineId: string | null },
): Promise<Place> {
  return {
    userId: "userId" in reader ? reader.userId : null,
    threads: [conversationId, ...(await requests.above(conversationId))],
    routineId,
  };
}

/** The routine that a call works for. What it changes then starts no routine. */
async function workingFor(call: Call) {
  const routineId = await routineOf(call);
  if (routineId) {
    await call.records.routines.startNone();
  }
  return routineId;
}

/**
 * Until the call is saved, nobody can change the rule, take back what allows it or change the agents
 * that it names.
 */
export async function ruleFor(
  context: Call,
  tool: string,
  write: Write | Outside | null,
  { routineId, connected }: { routineId: string | null; connected?: Connected | undefined },
) {
  const {
    runtime: { tools },
    records,
    reader,
    job,
    agentId,
  } = context;
  if (write?.kind === "write") {
    if (write.savesAgent) {
      await records.agents.lock(agentId);
    }
    await records.agents.lockShared(write.agentIds.map((id) => id ?? agentId));
  }
  await records.toolRules.lockShared(agentId);
  const saved = await records.toolRules.of(agentId);
  const { conversationId } = job;
  const place = await placeOf(records, reader, {
    conversationId,
    routineId,
  });
  const own = ruleOf(tools, saved, tool, place, connected && defaultRule(connected.readOnly));
  const also = write?.kind === "write" ? write.also : undefined;
  const other = also ? ruleOf(tools, saved, also.tool, place) : "on";
  if (own === "off" || other === "off") {
    return { rule: "off", refusal: own === "off" || !also ? SWITCHED_OFF : also.refusal } as const;
  }
  const isOnlyMe = "agentId" in reader && reader.privateTo !== null;
  const asks = own === "ask" || other === "ask" || (isOnlyMe && asksEachTime.has(tool));
  return { rule: asks ? "ask" : "on" } as const;
}

interface Settled extends Pick<Outcome, "isDone" | "made"> {
  kind: "result";
  output: z.core.util.JSONType;
  waitsFor: { requestId: string; step: number; call: number; tool: string } | null;
}
const told = (output: Settled["output"]): Settled => ({
  kind: "result",
  output,
  isDone: false,
  waitsFor: null,
});

/**
 * Runs the call or puts it on a card. The same call as on an open card waits with that one, also
 * when it needs no approval by now, because the allowed one is about to run. What a person decided
 * about it while the model wrote counts too, because the model could not know.
 */
async function settle(
  context: Call,
  { toolName: tool, input, step, call, toolCallId, seen }: Pending,
  write: Write | Outside | null,
  connected: Connected | undefined,
): Promise<Settled | Outside> {
  const { records, job, agentId } = context;
  if (!write) {
    return told(unavailable);
  }
  const { rule, refusal } = await ruleFor(context, tool, write, {
    routineId: await workingFor(context),
    connected,
  });
  if (rule === "off") {
    return told(refusal);
  }
  if (!write.card) {
    return write.kind === "outside" ? write : told(await write.run(context));
  }
  const approval = write.kind === "outside" || write.run !== null;
  const waitsFor = (card: Omit<NonNullable<Settled["waitsFor"]>, "tool">): Settled => {
    const { requestId, step, call } = card;
    const named = { requestId, step, call, tool };
    return { ...told((approval ? waiting : asked)(named)), waitsFor: named };
  };
  const exact = z.json().parse(input) ?? {};
  const same = await records.requests.same(
    job.conversationId,
    { tool, input: exact },
    await records.events.decidedSince(job.conversationId, seen),
  );
  if (same) {
    return same.isWaiting ? waitsFor(same) : told(decidedMeanwhile({ ...same, tool }));
  }
  if (write.kind === "outside" && rule === "on") {
    return write;
  }
  if (write.kind === "write" && write.run && rule === "on") {
    return { ...told(null), ...(await write.run(context)) };
  }
  const card = await write.card(context);
  if (typeof card === "string") {
    return told(card);
  }
  const requestId = randomUUID();
  await records.requests.open({
    id: requestId,
    conversationId: job.conversationId,
    agentId,
    runId: job.runId,
    step,
    call,
    toolCallId,
    tool,
    kind: approval ? "approval" : card.content.kind === "takeover" ? "takeover" : "question",
    input: exact,
    title: card.title,
    content: card.content,
    ...(card.plan && {
      plan:
        "ids" in card.plan
          ? { ids: card.plan.ids }
          : { readers: card.plan.readers && { ...card.plan.readers } },
    }),
    askedId: card.askedId ?? null,
  });
  await records.threads.wake(job.conversationId);
  return waitsFor({ requestId, step, call });
}

const approvedPlan = z.union([
  z.object({
    readers: z.object({ readerIds: z.array(z.uuid()), roleIds: z.array(z.uuid()) }).nullable(),
  }),
  z.object({ ids: z.array(z.uuid()) }),
]);
function isSame(approved: z.infer<typeof approvedPlan>, now: NonNullable<Card["plan"]>) {
  if ("ids" in approved || "ids" in now) {
    return isDeepStrictEqual(approved, now);
  }
  return isSamePlan(approved, now);
}
/** People decided about what they saw, so a call that would do something else by now does nothing. */
const isAsShown = (card: Card, shown: Pick<Due, "title" | "content" | "plan">) =>
  card.title === shown.title &&
  (!card.plan || isSame(approvedPlan.parse(shown.plan), card.plan)) &&
  isDeepStrictEqual(requestContent.parse(card.content), requestContent.parse(shown.content));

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

const refuse = (output: string): Answer => ({ kind: "made", output, isDone: false, hasRun: false });

/** Runs an allowed call, or says why it does not run. */
async function runDue(
  call: Call,
  due: Due,
  write: Write | Outside | null,
): Promise<Answer | Outside> {
  const { rule, refusal } = await ruleFor(call, due.tool, write, {
    routineId: await workingFor(call),
  });
  if (rule === "off") {
    return refuse(refusal);
  }
  if (!write?.card || (write.kind === "write" && !write.run)) {
    return refuse(unavailable);
  }
  if (write.kind === "outside") {
    // For MCP, the pinned definition and original arguments are the whole card.
    if (isConnected(due.tool)) {
      return write;
    }
    const card = await write.card(call);
    if (typeof card === "string") {
      return refuse(card);
    }
    return isAsShown(card, due) ? write : refuse(DIFFERS);
  }
  const card = await write.card(call);
  if (typeof card === "string") {
    return refuse(card);
  }
  return isAsShown(card, due)
    ? { kind: "made", ...(await card.run()), hasRun: true }
    : refuse(DIFFERS);
}

type Answer = Outcome & { kind: "made"; hasRun: boolean };
const unknown: Answer = { kind: "made", output: UNKNOWN, isDone: false, hasRun: true };
const NO_REPLY = { text: "", lookups: [], doing: null, command: null };

/** A call and an approved card have different receipts. Both share the dispatch boundary. */
async function settleOne(
  context: Settling,
  item: (Pending & { kind: "pending" }) | (Due & { kind: "approved" }),
  last: boolean,
  connected: Connected | undefined,
) {
  const { runtime, reader, job, claim, signal } = context;
  const { step, call, toolCallId, input } = item;
  const approved = item.kind === "approved";
  const tool = approved ? item.tool : item.toolName;
  const version = approved ? item.run.agentVersion : context.version;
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
  const write = missing === null ? planned : answering(missing);
  const repeats = write?.kind === "outside" && write.repeats;
  const state = (records: WorkspaceRecords) =>
    records.events.callState(job.conversationId, item, approved);

  async function save(records: WorkspaceRecords, answer: Settled | Answer, afterStop = false) {
    const { requests, events } = records;
    // What a command or the browser did names nothing by its ID.
    if (answer.isDone && (connected || write?.kind === "write")) {
      await noteWritten({ records, job, step }, { connected, input, answer });
    }
    if (item.kind === "approved") {
      const { id: requestId, decidedBy: by } = item;
      if (!by || answer.kind !== "made") {
        throw new Error("An allowed call needs an answer for its card");
      }
      if (!(await requests.finish(requestId, answer.output, answer.isDone, afterStop))) {
        // Stop already wrote how the command that the run waited for ended.
        if (afterStop) {
          return;
        }
        throw new Error("An allowed call was handled twice");
      }
      await events.append(claim, {
        kind: "made",
        content: {
          requestId,
          step,
          call,
          toolCallId,
          tool,
          by,
          hasRun: answer.hasRun,
          output: answer.output,
        },
      });
      return;
    }
    const waitsFor = answer.kind === "result" ? answer.waitsFor : null;
    await events.append(claim, {
      kind: "result",
      content: { step, toolCallId, tool, output: answer.output, waitsFor },
    });
    if (last) {
      await records.tasks.notifyOfResults(job.conversationId);
    }
  }

  /** Recheck after preparation, immediately before committing sent. No network under this lock. */
  const underClaim = (mark?: {
    detail: z.core.util.JSONType;
    check: Parameters<Dispatch["markSent"]>[1];
  }) =>
    enterAs(
      runtime.database,
      job.workspaceId,
      reader,
      async ({ records }) => {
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
          return "lost" as const;
        }
        const prior = await state(records);
        if (prior === "done") {
          return "saved" as const;
        }
        if (prior === "sent") {
          if (write?.kind === "outside" && write.repeats) {
            return mark
              ? ("sent" as const)
              : { write, sent: await records.events.sent(job.conversationId, item) };
          }
          await save(records, unknown);
          return "saved" as const;
        }
        const entered = { ...context, records, run, step, call, toolCallId };
        const next = approved
          ? await runDue(entered, item, write)
          : await settle(entered, item, write, connected);
        if (next.kind !== "outside") {
          await save(records, next);
          return "saved" as const;
        }
        if (!mark) {
          return { write: next, sent: null };
        }
        if (mark.check && !(await mark.check(entered))) {
          await save(records, refuse(DIFFERS));
          return "saved" as const;
        }
        if (signal.aborted) {
          return "lost" as const;
        }
        await records.events.append(claim, {
          kind: "sent",
          content: { step, toolCallId, detail: mark.detail },
        });
        return "sent" as const;
      },
      write?.exclusive ? true : "shared",
    );

  const action = await underClaim();
  if (typeof action === "string") {
    return action === "saved";
  }
  let marked: "lost" | "sent" | "saved" | undefined;
  let attempted = false;
  const { sent } = action;
  const answer = await action.write
    .send({
      ...context,
      step,
      call,
      toolCallId,
      sent,
      approved: approved ? requestContent.parse(item.content) : null,
      show: (command) =>
        enterAs(runtime.database, job.workspaceId, reader, ({ records }) =>
          records.runs.saveDraft(claim, { ...NO_REPLY, command }),
        ),
      markSent: async (detail, check) => {
        if (attempted) {
          return false;
        }
        attempted = true;
        const result = await underClaim({ detail, check });
        if (typeof result !== "string") {
          throw new Error("Missing send decision");
        }
        marked = result;
        return marked === "sent";
      },
    })
    .catch((error: unknown) => {
      if (marked === "sent" && !repeats) {
        return unknown;
      }
      if (signal.aborted) {
        return null;
      }
      throw error;
    });
  if (marked === "lost" || marked === "saved") {
    return marked === "saved";
  }
  if (!answer) {
    return false;
  }
  const hasRun = marked === "sent" || sent !== null;
  // A real answer can arrive after Stop or takeover. The first receipt wins under the thread lock.
  return enterAs(runtime.database, job.workspaceId, reader, async ({ records }) => {
    const run = await records.runs.hold(job.conversationId);
    const held =
      !!run && run.id === job.runId && run.claim === claim.claim && run.status === "running";
    if (run && (hasRun || held)) {
      const done = (await state(records)) === "done";
      // Only the original sender may follow Stop's unknown receipt with the actual reply.
      const late =
        done &&
        approved &&
        run.status === "stopped" &&
        run.id === job.runId &&
        run.claim === claim.claim &&
        answer.output !== UNKNOWN &&
        connectedResult.safeParse(answer.output).data?.status !== "unknown";
      if (!done || late) {
        await save(records, { ...answer, kind: "made", hasRun }, late);
        await records.runs.saveDraft(claim, NO_REPLY);
      }
    }
    return held;
  });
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

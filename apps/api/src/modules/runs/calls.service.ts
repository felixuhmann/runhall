import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { Reader } from "../../database/actors.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import type { Connected } from "../connections/connections.schemas.ts";
import { ruleOf } from "../tools/registry.ts";
import { routineOf, unavailable } from "../tools/tool.ts";
import type { Call, Card, Outcome, Outside, Write } from "../tools/tool.ts";
import { defaultRule } from "../tools/tools.rules.ts";
import type { Place } from "../tools/tools.rules.ts";
import { asksEachTime, isAsShown } from "./approvals.rules.ts";
import { exactInput } from "./requests.schemas.ts";
import { asked, decidedMeanwhile, DIFFERS, SWITCHED_OFF, waiting } from "./requests.text.ts";

export type Pending = Awaited<ReturnType<WorkspaceRecords["events"]["pending"]>>[number];
export type Due = Awaited<ReturnType<WorkspaceRecords["requests"]["due"]>>[number];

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

type Exact = ReturnType<typeof exactInput>;
export interface Settled extends Pick<Outcome, "isDone" | "made"> {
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
export async function settle(
  context: Call,
  pending: Pending,
  write: Write | Outside | null,
  connected: Connected | undefined,
): Promise<Settled | Outside> {
  const { records, job } = context;
  const { toolName: tool, input, seen } = pending;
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
  const exact = exactInput(input);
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
  return typeof card === "string"
    ? told(card)
    : waitsFor(await openCard(context, { ...pending, input: exact }, card, approval));
}

/** Puts a call or a question on a card, which wakes the thread. */
async function openCard(
  { records, job, agentId }: Call,
  { toolName: tool, input, step, call, toolCallId }: Omit<Pending, "input"> & { input: Exact },
  { title, content, plan, askedId }: Card,
  approval: boolean,
) {
  const requestId = randomUUID();
  const question = content.kind === "takeover" ? "takeover" : "question";
  await records.requests.open({
    id: requestId,
    conversationId: job.conversationId,
    agentId,
    runId: job.runId,
    step,
    call,
    toolCallId,
    tool,
    kind: approval ? "approval" : question,
    input,
    title,
    content,
    ...(plan && {
      plan: "ids" in plan ? { ids: plan.ids } : { readers: plan.readers && { ...plan.readers } },
    }),
    askedId: askedId ?? null,
  });
  await records.threads.wake(job.conversationId);
  return { requestId, step, call };
}

export type Answer = Outcome & { kind: "made"; hasRun: boolean };
export const refuse = (output: string): Answer => ({
  kind: "made",
  output,
  isDone: false,
  hasRun: false,
});

/** Runs an allowed call, or says why it does not run. */
export async function runDue(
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

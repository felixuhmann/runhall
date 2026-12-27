import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { requestContent } from "@company/shared";
import { z } from "zod";
import { asked, decidedMeanwhile, DIFFERS, SWITCHED_OFF, waiting } from "../domain/request.ts";
import { asksEachTime } from "../domain/learning.ts";
import type { Place } from "../domain/tool-rule.ts";
import type { Reader } from "../repositories/database.ts";
import type { Claim } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { isSamePlan } from "./agent-pages.ts";
import { enterAs } from "./gate.ts";
import { prepareWrite, ruleOf } from "./tools/registry.ts";
import { unavailable } from "./tools/tool.ts";
import type { Call, Card, RunContext, Write } from "./tools/tool.ts";

type Settling = RunContext & { agentId: string; claim: Claim; signal: AbortSignal };
type Pending = Awaited<ReturnType<WorkspaceRecords["runs"]["pending"]>>[number];
type Due = Awaited<ReturnType<WorkspaceRecords["requests"]["due"]>>[number];

/** What decides whether a call asks: the person of a private agent, the thread and those above it. */
export async function placeOf(
  { requests }: Pick<WorkspaceRecords, "requests">,
  reader: Reader,
  conversationId: string,
): Promise<Place> {
  return {
    userId: "userId" in reader ? reader.userId : null,
    threads: [conversationId, ...(await requests.above(conversationId))],
  };
}

/**
 * One transaction under the claim, so that an effect, its card and its result are saved together.
 * After a crash only what is missing is done again. Returns false when someone else has the run.
 */
function underClaim(
  context: Settling,
  { step, toolCallId, write }: { step: number; toolCallId: string; write: Write | null },
  work: (call: Call) => Promise<void>,
): Promise<boolean> {
  const { runtime, job, reader, claim } = context;
  return enterAs(
    runtime.database,
    job.workspaceId,
    reader,
    async ({ records }) => {
      const run = await records.runs.holdBoth(job.conversationId, write?.into ?? null);
      if (!run || run.id !== job.runId || run.claim !== claim.claim || run.status !== "running") {
        return false;
      }
      await work({ ...context, records, run, step, toolCallId });
      return true;
    },
    write?.exclusive ? true : "shared",
  );
}

/**
 * Until the call is saved, nobody can change the rule, take back what allows it or change the agents
 * that it names.
 */
export async function ruleFor(
  { records, reader, job, agentId }: Call,
  tool: string,
  write: Write | null,
) {
  if (write?.savesAgent) {
    await records.agents.lock(agentId);
  }
  await records.agents.lockShared((write?.agentIds ?? []).map((id) => id ?? agentId));
  await records.toolRules.lockShared(agentId);
  const saved = await records.toolRules.of(agentId);
  const rule = ruleOf(saved, tool, await placeOf(records, reader, job.conversationId));
  const isOnlyMe = "agentId" in reader && reader.privateTo !== null;
  return rule === "on" && isOnlyMe && asksEachTime.has(tool) ? "ask" : rule;
}

interface Settled {
  output: z.core.util.JSONType;
  waitsFor: { requestId: string; step: number; call: number; tool: string } | null;
}
const told = (output: Settled["output"]): Settled => ({ output, waitsFor: null });

/**
 * Runs the call or puts it on a card. The same call as on an open card waits with that one, also
 * when it needs no approval by now, because the allowed one is about to run. What a person decided
 * about it while the model wrote counts too, because the model could not know.
 */
async function settle(
  context: Call,
  { toolName: tool, input, step, call, toolCallId, seen }: Pending,
  write: Write | null,
): Promise<Settled> {
  const { records, job, agentId } = context;
  if (!write) {
    return told(unavailable);
  }
  const rule = await ruleFor(context, tool, write);
  if (rule === "off") {
    return told(SWITCHED_OFF);
  }
  if (!write.card) {
    return told(await write.run(context));
  }
  const waitsFor = (card: Omit<NonNullable<Settled["waitsFor"]>, "tool">): Settled => {
    const { requestId, step, call } = card;
    const named = { requestId, step, call, tool };
    return { output: (write.run ? waiting : asked)(named), waitsFor: named };
  };
  const exact = z.json().parse(input) ?? {};
  const same = await records.requests.same(
    job.conversationId,
    { tool, input: exact },
    await records.runs.decidedSince(job.conversationId, seen),
  );
  if (same) {
    return same.isWaiting ? waitsFor(same) : told(decidedMeanwhile({ ...same, tool }));
  }
  if (write.run && rule === "on") {
    return told((await write.run(context)).output);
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
    kind: write.run ? "approval" : "question",
    input: exact,
    title: card.title,
    content: card.content,
    ...(card.plan && {
      plan:
        "people" in card.plan
          ? { people: card.plan.people }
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
  z.object({ people: z.array(z.uuid()) }),
]);
function isSame(approved: z.infer<typeof approvedPlan>, now: NonNullable<Card["plan"]>) {
  if ("people" in approved || "people" in now) {
    return isDeepStrictEqual(approved, now);
  }
  return isSamePlan(approved, now);
}
/** People decided about what they saw, so a call that would do something else by now does nothing. */
const isAsShown = (card: Card, shown: Pick<Due, "title" | "content" | "plan">) =>
  card.title === shown.title &&
  (!card.plan || isSame(approvedPlan.parse(shown.plan), card.plan)) &&
  isDeepStrictEqual(requestContent.parse(card.content), requestContent.parse(shown.content));

const refuse = (output: string) => ({ output, isDone: false, hasRun: false });

/** Runs an allowed call, or says why it does not run. */
async function runDue(call: Call, due: Due, write: Write | null) {
  if ((await ruleFor(call, due.tool, write)) === "off") {
    return refuse(SWITCHED_OFF);
  }
  if (!write?.card || !write.run) {
    return refuse(unavailable);
  }
  const card = await write.card(call);
  if (typeof card === "string") {
    return refuse(card);
  }
  return isAsShown(card, due) ? { ...(await card.run()), hasRun: true } : refuse(DIFFERS);
}

/** Uses the input from the card and never a new one. */
function settleDue(context: Settling, due: Due) {
  const { id: requestId, step, call, toolCallId, tool, input, decidedBy } = due;
  const write = prepareWrite(context, tool, input);
  return underClaim(context, { step, toolCallId, write }, async (entered) => {
    const { output, isDone, hasRun } = await runDue(entered, due, write);
    if (!decidedBy || !(await entered.records.requests.finish(requestId, output, isDone))) {
      throw new Error("An allowed call was handled twice");
    }
    await entered.records.runs.append(context.claim, {
      kind: "made",
      content: { requestId, step, call, toolCallId, tool, by: decidedBy, hasRun, output },
    });
  });
}

/** Finishes the calls of the last step, and then those that a person allowed since. */
export async function settleCalls(
  context: Settling,
  { pending, due }: { pending: Array<Pending>; due: Array<Due> },
) {
  const { job, claim, signal } = context;
  for (const call of pending) {
    if (signal.aborted) {
      return false;
    }
    const { step, toolCallId, toolName, input } = call;
    const write = prepareWrite(context, toolName, input);
    const isSaved = await underClaim(context, { step, toolCallId, write }, async (entered) => {
      const { runs, tasks } = entered.records;
      const outcome = await settle(entered, call, write);
      await runs.append(claim, {
        kind: "result",
        content: { step, toolCallId, tool: toolName, ...outcome },
      });
      if (
        call === pending.at(-1) &&
        (await tasks.open(job.conversationId)).some((task) => task.endedAt)
      ) {
        await tasks.notify(job.conversationId);
      }
    });
    if (!isSaved) {
      return false;
    }
  }
  for (const request of due) {
    if (signal.aborted || !(await settleDue(context, request))) {
      return false;
    }
  }
  return true;
}

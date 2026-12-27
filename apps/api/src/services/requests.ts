import { randomUUID } from "node:crypto";
import { requestCard, requestContent } from "@company/shared";
import type { DecideInput, RequestCard, RequestContent } from "@company/shared";
import type { RunEvent } from "../domain/run.ts";
import { isConnected } from "../domain/connected.ts";
import { resultOf, changeBy } from "../domain/lookup.ts";
import { asksEachTime } from "../domain/learning.ts";
import { nameOf } from "../repositories/actor-records.ts";
import type { HandBack } from "../repositories/queue.ts";
import type { RunKey } from "../repositories/run-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { transition } from "./tasks.ts";
import { settingOf } from "./tools/registry.ts";

interface Target {
  workspaceId: string;
  requestId: string;
}

type Row = Awaited<ReturnType<WorkspaceRecords["requests"]["shown"]>>[number];
type Found = NonNullable<Awaited<ReturnType<WorkspaceRecords["requests"]["find"]>>>;

/** As this person sees them. Someone who only sees a thread above may not use the agent. */
export async function toCards(
  { requests, toolRules }: WorkspaceRecords,
  rows: Array<Row>,
): Promise<Array<RequestCard>> {
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map(({ id }) => id);
  const access = await requests.access(ids);
  const allowed = await toolRules.stillAllowed(ids);
  return rows.map((row) => {
    const { id, agentId, agent, decidedBy, decider, result } = row;
    const { canUse = false, isPublic = false, isOnlyMe = false } = access.get(id) ?? {};
    const change = result === null ? null : changeBy({ tool: row.tool, output: result });
    return requestCard.parse({
      ...row,
      agent: { id: agentId, name: agent.name, face: agent.face },
      tool: isConnected(row.tool) ? row.title : (settingOf([], row.tool)?.title ?? row.tool),
      asked: row.asked && nameOf(row.asked),
      since: row.createdAt.toISOString(),
      by: decidedBy && decider ? { userId: decidedBy, name: nameOf(decider) } : null,
      at: row.decidedAt?.toISOString() ?? null,
      isStillAllowed: allowed.has(id),
      connected: change?.kind === "connected" ? change.status : null,
      canAllowAlways: canUse,
      asksEachTime: isPublic && isOnlyMe && asksEachTime.has(row.tool),
      isPublic,
      result: result === null ? null : resultOf(result, row.tool),
    });
  });
}

/** The cards of a thread and of the tasks below it. */
export const visibleRequests = async (records: WorkspaceRecords, conversationId: string) =>
  toCards(records, await records.requests.shown(conversationId));

async function existing({ requests }: WorkspaceRecords, requestId: string): Promise<Found> {
  const found = await requests.find(requestId);
  if (!found) {
    throw new Problem("not_found");
  }
  return found;
}

export async function describe(records: WorkspaceRecords, requestId: string) {
  const [card] = await toCards(records, [await existing(records, requestId)]);
  if (!card) {
    throw new Problem("not_found");
  }
  return card;
}

export function readRequestContent(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: Target,
): Promise<RequestContent> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    requestContent.parse((await existing(records, requestId)).content),
  );
}

/**
 * Brings a decision to the agent. Needs `hold` and the access of whoever reads in the thread. A run
 * under way takes it in its next step, a paused one goes on, and otherwise a new one begins.
 */
async function resume(
  records: WorkspaceRecords,
  run: NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>,
  {
    conversationId,
    askedIn,
    forId,
    by,
  }: { conversationId: string; askedIn: string; forId: string; by: string },
  event: RunEvent,
) {
  const { runs, tasks, agents } = records;
  const key = { conversationId, runId: run.id };
  const edge = await tasks.of(conversationId);
  const group = edge && !edge.endedAt ? run.requestId : undefined;
  if (run.status === "complete" || run.status === "stopped") {
    const thread = await runs.thread(conversationId);
    const [agent] = thread?.agent ? await agents.usable(thread.agent.id) : [];
    if (!agent) {
      throw new Problem("not_found");
    }
    key.runId = randomUUID();
    await runs.start({ userId: forId, version: agent.number }, key, event, {
      requestId: group ?? key.runId,
      handOffs: 0,
      goesOnFrom: askedIn,
      ...(group && { group }),
    });
  } else {
    await runs.append(key, event);
    if (run.status === "paused") {
      await runs.continue(
        { ...key, claim: run.claim, reason: run.reason },
        { id: randomUUID(), text: null, by, delegateTo: null, skillIds: [], files: [] },
        group,
      );
    } else {
      await runs.setHandOffs(run.id, 0);
    }
  }
  return key;
}

/** What the row and the history keep of a decision. Refuses one that does not fit the card. */
function outcomeOf({ kind, content }: Found, input: DecideInput) {
  if (kind === "takeover" || (kind === "question") !== (input.decision === "answer")) {
    throw new Problem("invalid");
  }
  switch (input.decision) {
    case "answer": {
      const shown = requestContent.parse(content);
      const { answers } = input;
      if (shown.kind !== "questions" || shown.questions.length !== answers.length) {
        throw new Problem("invalid");
      }
      const said = shown.questions.map(({ question }, index) => ({
        question,
        text: answers[index] ?? "",
      }));
      return {
        saved: { state: "answered" as const, answers },
        told: { kind: "answer" as const, answers: said },
      };
    }
    case "allow":
      return {
        saved: { state: "allowed" as const, allowance: input.allowance },
        told: { kind: "allow" as const },
      };
    case "decline":
      return {
        saved: { state: "declined" as const, reason: input.reason },
        told: { kind: "decline" as const, reason: input.reason },
      };
  }
}

/**
 * Saves what the person allowed beyond this one call. Under the lock that an editor takes as well,
 * so that an allowance never outlives a change of the rule. Returns nothing when the tool does not
 * ask, because then there is nothing to allow.
 */
async function grantFor(
  { toolRules, requests }: WorkspaceRecords,
  { id: requestId, agentId, tool: name }: Found,
  input: Extract<DecideInput, { decision: "allow" }>,
  personId: string,
) {
  if (input.allowance === "once") {
    return null;
  }
  await toolRules.lock(agentId);
  const setting = settingOf((await toolRules.of(agentId)).rules, name);
  if (setting?.rule !== "ask") {
    return null;
  }
  const isPublic = (await requests.access([requestId])).get(requestId)?.isPublic;
  return {
    requestId,
    agentId,
    tool: setting.key,
    grantedBy: personId,
    conversationId: input.allowance === "thread" ? input.conversationId : null,
    userId: input.allowance === "always" && !isPublic ? personId : null,
  };
}

/**
 * Where they allow it has to show them the card, and Always needs the right to use the agent. What
 * would show others something from an Only me thread is allowed one by one.
 */
async function checkAllowance(
  { requests }: WorkspaceRecords,
  { id, threads, tool }: Found,
  input: Extract<DecideInput, { decision: "allow" }>,
) {
  if (input.allowance === "once") {
    return;
  }
  const access = (await requests.access([id])).get(id);
  if (access?.isPublic && access.isOnlyMe && asksEachTime.has(tool)) {
    throw new Problem("invalid");
  }
  if (
    input.allowance === "thread" &&
    !threads.some(({ conversationId }) => conversationId === input.conversationId)
  ) {
    throw new Problem("invalid");
  }
  if (input.allowance === "always" && !access?.canUse) {
    throw new Problem("forbidden");
  }
}

/**
 * The decision, what it allows from now on and the job that carries on commit together. Everyone who
 * changes a card holds the run of its thread, so the first decision counts. Neither a model nor a
 * budget is needed: an allowed call runs before the next model request.
 */
export async function decide(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: Target,
  input: DecideInput,
): Promise<RequestCard> {
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const request = await existing(records, requestId);
    const { conversationId, step, call, tool } = request;
    const { saved, told } = outcomeOf(request, input);
    if (input.decision === "allow") {
      await checkAllowance(records, request, input);
    }
    const grant = await records.asThreadReader(conversationId, async () => {
      const latest = await records.runs.hold(conversationId);
      if (!latest) {
        throw new Problem("not_found");
      }
      if (!(await records.requests.decide(requestId, actor.id, saved))) {
        return null;
      }
      const forId = await records.requests.forId(requestId);
      const allowed =
        input.decision === "allow" ? await grantFor(records, request, input, actor.id) : null;
      await transition(records, conversationId, () =>
        resume(
          records,
          latest,
          { conversationId, askedIn: request.runId, forId, by: actor.id },
          {
            kind: "decided",
            content: { requestId, step, call, tool, by: actor.id, decision: told },
          },
        ),
      );
      // Last, because it changes threads above this one without the lock on their runs.
      await records.threads.wake(conversationId);
      return allowed;
    });
    if (grant) {
      await records.toolRules.allow(grant);
    }
    return describe(records, requestId);
  });
}

/** Takes back what a card allowed. The next call asks again, and nothing that ran is undone. */
export function askAgain(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: Target,
): Promise<RequestCard> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const { agentId } = await existing(records, requestId);
    await records.toolRules.lock(agentId);
    await records.toolRules.takeBack(requestId);
    return describe(records, requestId);
  });
}

/** Hand-back and the timer can race. The run lock and the open state give each card one answer. */
export async function returned(records: WorkspaceRecords, job: HandBack) {
  const { conversationId, by } = job;
  await answerTakeovers(records, conversationId, by);
  const thread = await records.runs.thread(conversationId);
  if (thread?.agent) {
    for (const { conversationId: task } of await records.requests.takeoverTasks(
      conversationId,
      thread.agent.id,
    )) {
      await records.asThreadReader(task, () => answerTakeovers(records, task, by));
    }
  }
}

async function answerTakeovers(records: WorkspaceRecords, conversationId: string, by: string) {
  const latest = await records.runs.hold(conversationId);
  if (!latest) {
    return;
  }
  let resumed: RunKey | undefined;
  for (const {
    id: requestId,
    step,
    call,
    tool,
    runId: askedIn,
  } of await records.requests.takeovers(conversationId)) {
    if (!(await records.requests.decide(requestId, by, { state: "answered", answers: [] }))) {
      continue;
    }
    const event: RunEvent = {
      kind: "decided",
      content: { requestId, step, call, tool, by, decision: { kind: "handed_back" } },
    };
    if (resumed) {
      await records.runs.append(resumed, event);
    } else {
      const forId = await records.requests.forId(requestId);
      resumed = await transition(records, conversationId, () =>
        resume(records, latest, { conversationId, askedIn, forId, by }, event),
      );
    }
  }
}

/** A person wrote to the agent instead of answering. Needs `hold`. Approvals stay open. */
export async function closeQuestions({ requests, runs }: WorkspaceRecords, run: RunKey) {
  for (const { id, step, call, tool } of await requests.close(run.conversationId, "approval")) {
    const content = { requestId: id, step, call, tool, because: "message" as const };
    await runs.append(run, { kind: "closed", content });
  }
}

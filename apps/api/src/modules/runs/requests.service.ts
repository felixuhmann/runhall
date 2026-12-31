import { MAC, requestCard, requestContent } from "@company/shared";
import type { DecideInput, RequestCard, RequestContent } from "@company/shared";
import { asksEachTime } from "../learning/learning.schemas.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import type { RunEvent } from "./history.rules.ts";
import { resultOf, changeBy } from "../tools/results.text.ts";
import { nameOf } from "../../database/actors.ts";
import type { HandBack } from "../../platform/queue.ts";
import type { RunKey } from "./runs.repository.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { answersTo, carryOn, resume } from "./decisions.service.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { transition } from "./tasks.service.ts";
import { settingOf } from "../tools/registry.ts";

interface Target {
  workspaceId: string;
  requestId: string;
}

type Row = Awaited<ReturnType<WorkspaceRecords["requests"]["shown"]>>[number];
type Found = NonNullable<Awaited<ReturnType<WorkspaceRecords["requests"]["find"]>>>;
type Allowed = Extract<DecideInput, { decision: "allow" }>;

/** Whether someone can allow more on this card than its one call, or did so for its routine. */
const canAllowMore = ({ kind, state, allowance }: Pick<Row, "kind" | "state" | "allowance">) =>
  kind === "approval" && (state === "open" || state === "expired" || allowance === "routine");

/** The routine that each of these cards asks for, by the ID of the card, as far as whoever acts sees it. */
async function routinesOf(
  { runs, routines, asThreadReader }: WorkspaceRecords,
  cards: Array<Pick<Row, "id" | "conversationId" | "step">>,
) {
  if (cards.length === 0) {
    return new Map<string, NonNullable<RequestCard["routine"]>>();
  }
  const works = await runs.worksOf(cards);
  const caused = [];
  for (const [index, card] of cards.entries()) {
    // Whoever sees the card may not be able to open the task that asks.
    const work =
      works[index] ??
      (await asThreadReader(card.conversationId, async () => (await runs.worksOf([card]))[0]));
    if (work?.routineId) {
      caused.push({ cardId: card.id, routineId: work.routineId });
    }
  }
  const named = await routines.names([...new Set(caused.map(({ routineId }) => routineId))]);
  const byId = new Map(named.map((routine) => [routine.id, routine]));
  return new Map(
    caused.flatMap(({ cardId, routineId }) => {
      const routine = byId.get(routineId);
      return routine ? [[cardId, routine] as const] : [];
    }),
  );
}

/** As this person sees them. Someone who only sees a thread above may not use the agent. */
export async function toCards(
  records: WorkspaceRecords,
  rows: Array<Row>,
): Promise<Array<RequestCard>> {
  const { requests, runs, toolRules } = records;
  if (rows.length === 0) {
    return [];
  }
  const ids = rows.map(({ id }) => id);
  const access = await requests.access(ids);
  const allowed = await toolRules.stillAllowed(ids);
  const running = new Set<string>();
  const routines = await routinesOf(records, rows.filter(canAllowMore));
  for (const { id, conversationId, tool, state, result, step, toolCallId } of rows) {
    const isDue = tool === MAC && state === "allowed" && result === null;
    if (isDue && (await runs.sent(conversationId, { step, toolCallId }))) {
      running.add(id);
    }
  }
  return rows.map((row) => {
    const { id, agentId, agent, decidedBy, decider, result } = row;
    const { canUse = false, isPublic = false, isOnlyMe = false } = access.get(id) ?? {};
    const change = result === null ? null : changeBy({ tool: row.tool, output: result });
    return requestCard.parse({
      ...row,
      agent: { id: agentId, name: agent.name, face: agent.face },
      tool:
        isConnected(row.tool) || row.tool === MAC
          ? row.title
          : (settingOf([], row.tool)?.title ?? row.tool),
      asked: row.asked && nameOf(row.asked),
      since: row.createdAt.toISOString(),
      by: decidedBy && decider ? { id: decidedBy, name: nameOf(decider) } : null,
      at: row.decidedAt?.toISOString() ?? null,
      isStillAllowed: allowed.has(id),
      routine: routines.get(id) ?? null,
      connected: change?.kind === "connected" ? change.status : null,
      mac:
        row.tool !== MAC
          ? null
          : result === null
            ? running.has(id)
              ? "running"
              : "waiting"
            : change?.kind === "mac"
              ? change.status
              : "not_run",
      canAllowAlways: canUse,
      asksEachTime: row.tool === MAC || (isPublic && isOnlyMe && asksEachTime.has(row.tool)),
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

/** What the row and the history keep of a decision. Refuses one that does not fit the card. */
function outcomeOf(request: Found, input: DecideInput) {
  if (
    request.kind === "takeover" ||
    (request.kind === "question") !== (input.decision === "answer")
  ) {
    throw new Problem("invalid");
  }
  switch (input.decision) {
    case "answer": {
      const answered = answersTo(request, input.answers);
      if (!answered) {
        throw new Problem("invalid");
      }
      return answered;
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
  { input, routineId, personId }: { input: Allowed; routineId: string | null; personId: string },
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
    routineId,
    userId: input.allowance === "always" && !isPublic ? personId : null,
  };
}

/**
 * Returns the routine that they allow it for, if any. Where they allow it has to show them the card or
 * the routine, and Always needs the right to use the agent. What would show others something from an
 * Only me thread, or acts on the computer of the person, is allowed one by one.
 */
async function checkAllowance(
  records: WorkspaceRecords,
  request: Found,
  input: Allowed,
): Promise<string | null> {
  const { id, threads, tool } = request;
  if (input.allowance === "once") {
    return null;
  }
  if (tool === MAC) {
    throw new Problem("invalid");
  }
  const access = (await records.requests.access([id])).get(id);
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
  if (input.allowance !== "routine") {
    return null;
  }
  const routine = (await routinesOf(records, [request])).get(id);
  if (!routine) {
    throw new Problem("invalid");
  }
  return routine.id;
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
    const { conversationId } = request;
    const { saved, told } = outcomeOf(request, input);
    const routineId =
      input.decision === "allow" ? await checkAllowance(records, request, input) : null;
    const grant = await records.asThreadReader(conversationId, async () => {
      const latest = await records.runs.hold(conversationId);
      if (!latest) {
        throw new Problem("not_found");
      }
      if (!(await records.requests.decide(requestId, actor.id, saved))) {
        return null;
      }
      const allowed =
        input.decision === "allow"
          ? await grantFor(records, request, { input, routineId, personId: actor.id })
          : null;
      const decided = { by: actor.id, for: null, routineId: null, decision: told, handOffs: null };
      await carryOn(records, latest, request, decided);
      return allowed;
    });
    if (grant) {
      await records.toolRules.allow(grant);
    }
    return describe(records, requestId);
  });
}

/**
 * Nobody answered the card before the next run, so the call it shows never happens. From now on the
 * routine may use the tool without asking. Doing it twice changes nothing.
 */
export function allowInRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: Target,
): Promise<RequestCard> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const request = await existing(records, requestId);
    if (request.kind !== "approval" || request.state !== "expired") {
      throw new Problem("invalid");
    }
    const input = { decision: "allow", allowance: "routine" } as const;
    const routineId = await checkAllowance(records, request, input);
    const grant = await grantFor(records, request, { input, routineId, personId: actor.id });
    if (!grant) {
      throw new Problem("changed_elsewhere");
    }
    if (!(await records.toolRules.stillAllowed([requestId])).has(requestId)) {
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
      content: {
        requestId,
        step,
        call,
        tool,
        by,
        for: null,
        routineId: null,
        decision: { kind: "handed_back" },
      },
    };
    if (resumed) {
      await records.runs.append(resumed, event);
    } else {
      const forId = await records.requests.forId(requestId);
      resumed = await transition(records, conversationId, () =>
        resume(records, latest, { conversationId, askedIn, forId, by, handOffs: null }, event),
      );
    }
  }
}

/** A person wrote to the agent instead of answering. Needs `hold`. Approvals stay open. */
export async function closeQuestions({ requests, runs }: WorkspaceRecords, run: RunKey) {
  for (const { id, step, call, tool } of await requests.close(run.conversationId, "questions")) {
    const content = { requestId: id, step, call, tool, because: "message" as const };
    await runs.append(run, { kind: "closed", content });
  }
}

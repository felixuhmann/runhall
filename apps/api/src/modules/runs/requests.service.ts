import { MAC, requestCard, requestContent } from "@company/shared";
import type { RequestCard, RequestContent } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { nameOf } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { HandBack } from "../../platform/queue.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import { asksEachTime } from "../learning/look-back.text.ts";
import { settingOf } from "../tools/registry.ts";
import type { AgentTools } from "../tools/registry.ts";
import { resultOf, changeBy } from "../tools/results.text.ts";
import { resume } from "./decisions.service.ts";
import type { RunKey } from "./events.repository.ts";
import type { RunEvent } from "./runs.schemas.ts";
import { transition } from "./tasks.service.ts";

export interface Target {
  workspaceId: string;
  requestId: string;
}

type Row = Awaited<ReturnType<WorkspaceRecords["requests"]["shown"]>>[number];
export type Found = NonNullable<Awaited<ReturnType<WorkspaceRecords["requests"]["find"]>>>;

/** Whether someone can allow more on this card than its one call, or did so for its routine. */
const canAllowMore = ({ kind, state, allowance }: Pick<Row, "kind" | "state" | "allowance">) =>
  kind === "approval" && (state === "open" || state === "expired" || allowance === "routine");

/** The routine that each of these cards asks for, by the ID of the card, as far as whoever acts sees it. */
export async function routinesOf(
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
  tools: AgentTools,
  records: WorkspaceRecords,
  rows: Array<Row>,
): Promise<Array<RequestCard>> {
  const { requests, events, toolRules } = records;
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
    if (isDue && (await events.sent(conversationId, { step, toolCallId }))) {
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
          : (settingOf(tools, [], row.tool)?.title ?? row.tool),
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
export const visibleRequests = async (
  tools: AgentTools,
  records: WorkspaceRecords,
  conversationId: string,
) => toCards(tools, records, await records.requests.shown(conversationId));

export async function existing({ requests }: WorkspaceRecords, requestId: string): Promise<Found> {
  const found = await requests.find(requestId);
  if (!found) {
    throw new Problem("not_found");
  }
  return found;
}

export async function describe(tools: AgentTools, records: WorkspaceRecords, requestId: string) {
  const [card] = await toCards(tools, records, [await existing(records, requestId)]);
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

/** Hand-back and the timer can race. The run lock and the open state give each card one answer. */
export async function returned(records: WorkspaceRecords, job: HandBack) {
  const { conversationId, by } = job;
  await answerTakeovers(records, conversationId, by);
  const thread = await records.threads.thread(conversationId);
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
      await records.events.append(resumed, event);
    } else {
      const forId = await records.requests.forId(requestId);
      resumed = await transition(records, conversationId, () =>
        resume(records, latest, { conversationId, askedIn, forId, by, handOffs: null }, event),
      );
    }
  }
}

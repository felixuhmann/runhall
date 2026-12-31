import { MAC } from "@company/shared";
import type { DecideInput, RequestCard } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { asksEachTime } from "../learning/look-back.text.ts";
import { settingOf } from "../tools/registry.ts";
import type { AgentTools } from "../tools/registry.ts";
import { answersTo, carryOn } from "./decisions.service.ts";
import type { RunKey } from "./events.repository.ts";
import type { Found, Target } from "./requests.service.ts";
import { routinesOf, existing, describe } from "./requests.service.ts";

type Allowed = Extract<DecideInput, { decision: "allow" }>;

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
  tools: AgentTools,
  { toolRules, requests }: WorkspaceRecords,
  { id: requestId, agentId, tool: name }: Found,
  { input, routineId, personId }: { input: Allowed; routineId: string | null; personId: string },
) {
  if (input.allowance === "once") {
    return null;
  }
  await toolRules.lock(agentId);
  const setting = settingOf(tools, (await toolRules.of(agentId)).rules, name);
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
  { database, tools }: Runtime,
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
          ? await grantFor(tools, records, request, { input, routineId, personId: actor.id })
          : null;
      const decided = { by: actor.id, for: null, routineId: null, decision: told, handOffs: null };
      await carryOn(records, latest, request, decided);
      return allowed;
    });
    if (grant) {
      await records.toolRules.allow(grant);
    }
    return describe(tools, records, requestId);
  });
}

/**
 * Nobody answered the card before the next run, so the call it shows never happens. From now on the
 * routine may use the tool without asking. Doing it twice changes nothing.
 */
export function allowInRoutine(
  { database, tools }: Runtime,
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
    const grant = await grantFor(tools, records, request, { input, routineId, personId: actor.id });
    if (!grant) {
      throw new Problem("changed_elsewhere");
    }
    if (!(await records.toolRules.stillAllowed([requestId])).has(requestId)) {
      await records.toolRules.allow(grant);
    }
    return describe(tools, records, requestId);
  });
}

/** Takes back what a card allowed. The next call asks again, and nothing that ran is undone. */
export function askAgain(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, requestId }: Target,
): Promise<RequestCard> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const { agentId } = await existing(records, requestId);
    await records.toolRules.lock(agentId);
    await records.toolRules.takeBack(requestId);
    return describe(tools, records, requestId);
  });
}

/** A person wrote to the agent instead of answering. Needs `hold`. Approvals stay open. */
export async function closeQuestions({ requests, events }: WorkspaceRecords, run: RunKey) {
  for (const { id, step, call, tool } of await requests.close(run.conversationId, "questions")) {
    const content = { requestId: id, step, call, tool, because: "message" as const };
    await events.append(run, { kind: "closed", content });
  }
}

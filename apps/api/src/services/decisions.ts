import { randomUUID } from "node:crypto";
import { isPlanPause, requestContent } from "@company/shared";
import type { z } from "zod";
import { HAND_OFFS } from "../domain/limits.ts";
import type { decided } from "../domain/request.ts";
import type { RunEvent } from "../domain/run.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { Problem } from "./problem.ts";
import { transition } from "./tasks.ts";

type Latest = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;
type Found = NonNullable<Awaited<ReturnType<WorkspaceRecords["requests"]["find"]>>>;

/** Its plan or key must not get another request before a person says so. */
const isPlanOut = ({ status, reason }: Latest) => status === "paused" && isPlanPause(reason);

const isTooFar = (handOffs: number | null) => handOffs !== null && handOffs > HAND_OFFS;

/** One answer for each question, or nothing when they do not fit the card. */
export function answersTo({ content }: Pick<Found, "content">, answers: Array<string>) {
  const shown = requestContent.parse(content);
  if (shown.kind !== "questions" || shown.questions.length !== answers.length) {
    return null;
  }
  return {
    saved: { state: "answered" as const, answers },
    told: {
      kind: "answer" as const,
      answers: shown.questions.map(({ question }, index) => ({
        question,
        text: answers[index] ?? "",
      })),
    },
  };
}

interface Resumed {
  conversationId: string;
  askedIn: string;
  forId: string;
  by: string;
  /** Of an agent that answered. Null when a person decided. */
  handOffs: number | null;
}

/**
 * Brings a decision to the agent that asked. Needs `hold` and the access of whoever reads in its
 * thread. A run under way takes it in its next step, and otherwise a new one begins. A person also
 * continues a paused one and begins the count of hand-offs again, unless the plan or key of its own
 * device failed. An agent does neither.
 */
export async function resume(
  { runs, tasks, agents }: WorkspaceRecords,
  run: Latest,
  { conversationId, askedIn, forId, by, handOffs }: Resumed,
  event: RunEvent,
) {
  const key = { conversationId, runId: run.id };
  const edge = await tasks.of(conversationId);
  const group = edge && !edge.endedAt ? run.requestId : undefined;
  if (run.status === "complete" || run.status === "stopped") {
    const thread = await runs.thread(conversationId);
    const [agent] = thread ? await agents.usable(thread.agent.id) : [];
    if (!agent) {
      throw new Problem("not_found");
    }
    key.runId = randomUUID();
    await runs.start({ userId: forId, version: agent.number }, key, event, {
      // It is still the work that asked, such as the run of a routine.
      requestId: group ?? (await runs.requestOf(askedIn)).requestId,
      handOffs: handOffs ?? 0,
      goesOnFrom: askedIn,
      ...(group && { group }),
      ...(isTooFar(handOffs) && { reason: "too_many_hand_offs" }),
    });
    return key;
  }
  await runs.append(key, event);
  if (handOffs !== null) {
    await runs.setHandOffs(run.id, Math.max(run.handOffs, handOffs));
  } else if (isPlanOut(run)) {
    return key;
  } else if (run.status === "paused") {
    await runs.continue(
      { ...key, claim: run.claim, reason: run.reason },
      { id: randomUUID(), text: null, by, delegateTo: null, skillIds: [], files: [] },
      group,
    );
  } else {
    await runs.setHandOffs(run.id, 0);
  }
  return key;
}

/** Saves who decided and lets the agent go on. Returns whether the work now waits for a person. */
export async function carryOn(
  records: WorkspaceRecords,
  run: Latest,
  { id: requestId, conversationId, runId: askedIn, step, call, tool }: Found,
  {
    handOffs,
    ...told
  }: Pick<z.infer<typeof decided>, "by" | "for" | "decision"> & Pick<Resumed, "handOffs">,
): Promise<boolean> {
  const { threads, requests } = records;
  const forId = await requests.forId(requestId);
  await transition(records, conversationId, () =>
    resume(
      records,
      run,
      { conversationId, askedIn, forId, by: told.by, handOffs },
      { kind: "decided", content: { requestId, step, call, tool, ...told } },
    ),
  );
  const waits = run.status === "paused" ? handOffs !== null || isPlanOut(run) : isTooFar(handOffs);
  // Last, because it changes threads above this one without the lock on their runs.
  await (handOffs === null || waits ? threads.wake(conversationId) : threads.stir(conversationId));
  return waits;
}

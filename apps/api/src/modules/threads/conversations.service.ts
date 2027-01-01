import { conversation as conversationContract, isUnderWay } from "@company/shared";
import type { Conversation, ConversationEvent, StepResults } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { usedBy } from "../runs/context.rules.ts";
import { visibleRequests } from "../runs/requests.service.ts";
import { namedIn } from "../runs/runs.schemas.ts";
import { visibleTasks } from "../runs/tasks.service.ts";
import { resultsIn, toScreen } from "../runs/timeline.rules.ts";
import type { AgentTools } from "../tools/registry.ts";
import type { Target } from "./threads.rules.ts";

const beginsRun = new Set(["question", "routine", "results", "decided", "company"]);

/** Whoever an event names on the screen and not in what is stored. */
function alsoNamed(event: ConversationEvent): Array<string> {
  if (event.kind === "result" && event.change?.kind === "note") {
    return [event.change.about];
  }
  return event.kind === "copied" ? [event.sharedBy] : [];
}

export async function describe(
  tools: AgentTools,
  records: WorkspaceRecords,
  conversationId: string,
  after = 0,
): Promise<Conversation> {
  const { runs, threads, actors, lookBacks } = records;
  const all = await runs.list(conversationId);
  const latest = all.at(-1);
  const thread = await threads.thread(conversationId);
  if (!latest || !thread) {
    throw new Problem("not_found");
  }
  const news = await records.events.list(conversationId, { after });
  // What a run used is added up from all its events, so only when one has begun or ended.
  const isGoingOn =
    after > 0 && isUnderWay(latest.status) && !news.some(({ event }) => beginsRun.has(event.kind));
  const events = after > 0 && !isGoingOn ? await records.events.list(conversationId) : news;
  const [run, ...earlier] = (isGoingOn ? [latest] : all.toReversed()).map((it) => ({
    ...it,
    used: isUnderWay(it.status)
      ? null
      : usedBy(
          events.filter(({ runId }) => runId === it.id),
          it.cutOff,
        ),
  }));
  // A follow-up can arrive between reading the runs and reading the events.
  const known = new Set(all.map(({ id }) => id));
  const shown = news.filter(({ runId }) => known.has(runId));
  const screen = shown.flatMap((row) => toScreen(row) ?? []);
  const named = [...namedIn(shown), ...screen.flatMap(alsoNamed)];
  return conversationContract.parse({
    id: conversationId,
    ...thread,
    tasks: await visibleTasks(records, conversationId),
    requests: await visibleRequests(tools, records, conversationId),
    names: Object.fromEntries(await actors.names(named)),
    events: screen,
    earlier: earlier.toReversed(),
    run,
    isLookingBack: await lookBacks.isLookBackPending(conversationId),
  });
}

export function readConversation(
  { database, tools }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
): Promise<Conversation> {
  return enter(database, { userId: actor.id, workspaceId, isSnapshot: true }, ({ records }) =>
    describe(tools, records, conversationId),
  );
}

/** What a step looked at stays as it was, also when the page has changed since. */
export function readStepResults(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  position: number,
): Promise<StepResults> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const event = await records.events.find(conversationId, position);
    if (!event) {
      throw new Problem("not_found");
    }
    return { results: resultsIn(event) };
  });
}

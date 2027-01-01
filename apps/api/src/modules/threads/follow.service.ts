import { setTimeout as sleep } from "node:timers/promises";
import { isUnderWay } from "@company/shared";
import type { Conversation } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { describe } from "./conversations.service.ts";
import type { Target } from "./threads.rules.ts";

const POLL_MS = 300;
/** How often a shared thread is looked at while nothing runs, because someone else can write. */
const IDLE_POLL_MS = 2000;

/**
 * Every look checks access again, so the stream ends for someone who lost a role or left, and for
 * nobody else. While nothing works, because the thread is quiet or waits for a person or a device, a
 * look reads its last position and status only.
 * A look that finds nothing new yields null, also while a model says nothing, so that whoever sends
 * can check the session as well.
 */
export async function* followConversation(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { after, signal }: { after: number; signal: AbortSignal },
): AsyncGenerator<{ position: number; conversation: Conversation } | null> {
  const request = { userId: actor.id, workspaceId: target.workspaceId, isSnapshot: true };
  let position = after;
  let shown = "";
  let quiet: Pick<Conversation, "run" | "isLookingBack"> | null = null;
  while (!signal.aborted) {
    const conversation = await enter(runtime.database, request, async ({ records }) => {
      const latest = await records.events.latest(target.conversationId);
      if (!latest) {
        throw new Problem("not_found");
      }
      if (
        quiet &&
        latest.position === position &&
        latest.run.status === quiet.run.status &&
        latest.run.waitsForDevice === quiet.run.waitsForDevice &&
        (await records.lookBacks.isLookBackPending(target.conversationId)) === quiet.isLookingBack
      ) {
        return null;
      }
      const news = await describe(runtime.tools, records, target.conversationId, position);
      // Not every event is shown, so the last one of these may not be the last.
      position = Math.max(latest.position, news.events.at(-1)?.position ?? 0);
      return news;
    });
    if (conversation) {
      const { events, run, isLookingBack } = conversation;
      const state = JSON.stringify([run, conversation.tasks, conversation.requests, isLookingBack]);
      if (events.length > 0 || state !== shown) {
        shown = state;
        yield { position, conversation };
      } else {
        yield null;
      }
      const active =
        (isUnderWay(run.status) && !run.waitsForDevice) || conversation.tasks.some((it) => it.open);
      quiet = active ? null : conversation;
    } else {
      yield null;
    }
    await sleep(quiet ? IDLE_POLL_MS : POLL_MS, undefined, { signal }).catch(() => undefined);
  }
}

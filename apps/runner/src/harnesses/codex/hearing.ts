import type { Heard } from "./app-server.ts";
import type { Around } from "./call.ts";
import type { Calls } from "./calls.ts";
import { completed, delta, patched, rerouted, spent, turnStarted, written } from "./events.ts";
import type { EndedTurn } from "./events.ts";
import { itemIn } from "./items.ts";

/** Takes what Codex says by itself, in order. `onEnd` comes when it says that the turn is over. */
export function hearing(
  { io, transcript, turn }: Pick<Around, "io" | "transcript" | "turn">,
  calls: Calls,
  onEnd: (ended: EndedTurn) => void,
) {
  const takes: Record<string, (params: unknown) => void> = {
    "turn/started": (params) => {
      turn.id = turnStarted.parse(params).turn.id;
    },
    "item/agentMessage/delta": (params) => {
      const draft = transcript.write(delta.parse(params).delta);
      if (draft !== null) {
        io.draft(draft);
      }
    },
    "item/started": (params) => {
      const its = itemIn(params);
      if (its) {
        calls.begin(its);
      }
    },
    "item/completed": (params) => {
      const { data: message } = written.safeParse(params);
      if (message) {
        transcript.add(message.item);
      }
      const its = itemIn(params);
      if (its) {
        calls.end(its);
      }
    },
    "item/fileChange/patchUpdated": (params) => {
      const { itemId, changes } = patched.parse(params);
      calls.change(itemId, (its) => itemIn({ item: { ...its, changes } }));
    },
    "thread/tokenUsage/updated": (params) => {
      const { tokenUsage, threadId, turnId } = spent.parse(params);
      // A thread that goes on first says its total, under the turn of before. That can come together
      // with the thread itself, before its ID is known here.
      if (!turn.threadId || threadId === turn.threadId) {
        transcript.spend(tokenUsage, turnId === turn.id);
      }
    },
    "model/rerouted": (params) => {
      const { threadId, toModel } = rerouted.parse(params);
      if (threadId === turn.threadId) {
        transcript.answersWith(toModel);
      }
    },
    "turn/completed": (params) => {
      turn.isOver = true;
      onEnd(completed.parse(params).turn);
    },
  };
  return (heard: Heard) => {
    if (heard.id === undefined) {
      takes[heard.method]?.(heard.params);
    } else {
      calls.ask(heard);
    }
  };
}

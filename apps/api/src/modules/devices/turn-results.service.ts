import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { answersIn } from "../runs/history.rules.ts";
import { picturesOf } from "../runs/pictures.rules.ts";
import type { Seen } from "../runs/pictures.schemas.ts";
import { whileHeld } from "./turn-state.service.ts";
import type { Turn, TurnState } from "./turn-state.service.ts";
import { savedResult } from "./turns.schemas.ts";

type Answers = Iterable<readonly [callId: string, output: unknown]>;

/** Sends each result once, with its picture. Without its turn, the next request begins one that has them all. */
export async function tell(state: TurnState, open: Turn, answers: Answers, pictures: Array<Seen>) {
  const results = [...answers].filter(([callId]) => open.waiting.has(callId));
  if (results.length === 0) {
    return;
  }
  const parts = results.map(([callId, output], index) => {
    const seen = pictures.find((it) => it.callId === callId);
    const picture = seen ? { tool: seen.tool, fileId: seen.fileId } : null;
    return {
      number: open.told + index + 1,
      result: savedResult.parse({ callId, output, picture }),
    };
  });
  if (await whileHeld(state, (turns) => turns.answer(state.claim, open.id, parts))) {
    open.told += parts.length;
    for (const [callId] of results) {
      open.waiting.delete(callId);
    }
  } else {
    state.turn = null;
  }
}

/**
 * Lets the harness go on to the other calls of a step while some have no result yet. The last results
 * wait for the next request, because only that knows whether something new ends the turn. The
 * harness would ask its model without it.
 */
export async function passOn(state: TurnState) {
  const { database, workspaceId, reader, run, turn: open } = state;
  if (!run || !open?.waiting.size || open.isOver) {
    return;
  }
  const last = await enterAs(database, workspaceId, reader, ({ records }) =>
    records.events.lastStep(run.runId),
  );
  const answers = last && answersIn(last.step.messages, last.results);
  if (answers && [...open.last].some((callId) => !answers.has(callId))) {
    await tell(state, open, answers, picturesOf(last.results));
  }
}

/**
 * Says whether a call may run, in the transaction that also saves this. Returns false when the
 * harness does not wait for it any more.
 */
export async function decide(
  state: TurnState,
  { actingAs, turns }: WorkspaceRecords,
  callId: string,
  verdict: { isAllowed: boolean; message: string },
) {
  const { turn: open, personId, claim } = state;
  if (!open || personId === null) {
    return false;
  }
  const part = { number: open.told + 1, result: { callId, ...verdict } };
  const isTold = await actingAs(personId, () => turns.answer(claim, open.id, [part]));
  open.told += isTold ? 1 : 0;
  state.turn = isTold ? open : null;
  return isTold;
}

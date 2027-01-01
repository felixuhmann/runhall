import { setTimeout as sleep } from "node:timers/promises";
import { enterAs } from "../../database/gate.ts";
import {
  addCost,
  asPerson,
  longer,
  nextNews,
  SOONEST_MS,
  whileHeld,
} from "./turn-state.service.ts";
import type { Turn, TurnState } from "./turn-state.service.ts";
import { isCost, isWord } from "./turns.rules.ts";
import type { Word } from "./turns.rules.ts";

/**
 * Lets the device end the turn for something new. Codex can run calls of its own beside the last one,
 * and this may not have heard of them. Returns whether a step comes first, and otherwise lets the turn
 * go, also after Stop. A new one looks by itself whether the device is away.
 */
export async function close(
  state: TurnState,
  open: Turn,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  if (await hasStep(state, open, signal)) {
    return true;
  }
  state.turn = null;
  state.hasClosed = true;
  return false;
}

/** Tells the device to end the turn. False when the run is not this worker's any more. */
async function askToClose(state: TurnState, open: Turn) {
  open.isClosing = true;
  const part = { number: open.told + 1, result: { isClosing: true as const } };
  const isTold = await whileHeld(state, (turns) => turns.answer(state.claim, open.id, [part]));
  open.told += isTold ? 1 : 0;
  return Boolean(isTold);
}

/** Whether nothing more comes from a turn that ends, or nobody may wait for it. */
async function isSilent(state: TurnState, news: Awaited<ReturnType<typeof nextNews>>) {
  if (news?.part) {
    const { part } = news;
    return part.kind === "failed" || (part.kind === "refused" && part.isOver);
  }
  if (!news || news.isAway || news.isLost) {
    return true;
  }
  return !(await whileHeld(state, () => Promise.resolve(true)));
}

async function hasStep(
  state: TurnState,
  open: Turn,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  if (!open.isClosing && !(await askToClose(state, open))) {
    return false;
  }
  let wait = SOONEST_MS;
  for (;;) {
    const news = await nextNews(state, open);
    const { part } = news ?? {};
    if (part?.kind === "step" && (part.isLast || part.calls.length > 0 || part.text.trim())) {
      return true;
    }
    open.heard += part ? 1 : 0;
    if (part?.kind === "step") {
      addCost(state, open.on, part);
    } else if (part?.kind === "refused") {
      state.isRefused = true;
    }
    if (await isSilent(state, news)) {
      return false;
    }
    if (!part) {
      await sleep(wait, undefined, signal ? { signal } : {}).catch(() => undefined);
      wait = longer(wait);
    }
    if (signal?.aborted) {
      return false;
    }
  }
}

/**
 * Waits for the next word about the calls of the last step. Null when none will come, `away` when
 * nobody hears from the device, and `lost` when the run is over or another worker has it.
 */
export async function nextWord(
  state: TurnState,
  signal: AbortSignal,
): Promise<Word | "lost" | "away" | null> {
  const said = state.left.shift();
  if (said) {
    return said;
  }
  const { database, workspaceId, reader, run, turn: open } = state;
  let wait = SOONEST_MS;
  while (open) {
    const news = await nextNews(state, open);
    if (news?.part) {
      const { part } = news;
      if (part.kind === "refused" && !part.isOver) {
        open.heard += 1;
        state.isRefused = true;
        continue;
      }
      if (part.kind === "step" && isCost(part)) {
        open.heard += 1;
        addCost(state, open.on, part);
        continue;
      }
      if (!isWord(part)) {
        return null;
      }
      open.heard += 1;
      return part;
    }
    if (
      signal.aborted ||
      !run ||
      !(await enterAs(database, workspaceId, reader, ({ records }) => records.claims.holds(run)))
    ) {
      return "lost";
    }
    if (news?.isAway) {
      return "away";
    }
    if (!news || news.isLost) {
      return null;
    }
    await sleep(wait, undefined, { signal }).catch(() => undefined);
    wait = longer(wait);
  }
  return null;
}

/** Reads what the turn of a worker that was lost had said. Nothing more can come of it. */
export async function pickUp(state: TurnState) {
  if (state.personId !== null) {
    const parts = await asPerson(state, (turns) => turns.left(state.claim));
    state.left = parts.filter(isWord);
    state.isRefused = parts.some((part) => part.kind === "refused");
  }
}

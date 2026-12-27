import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import type { Allowance } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { allow, calls, decide, jay, onlyCard, owner, team } from "./cards.ts";
import {
  holdAnswer,
  addPage,
  read,
  requestsAbout,
  say,
  setBudget,
  stop,
  stored,
  untilRun,
} from "./harness.ts";

/** Change it to try other orders. The same number always plans the same rounds. */
const SEED = 812_041;
const ROUNDS = 6;
const ALLOWANCES: Array<Allowance> = ["once", "always", "thread"];
const OTHERS = ["decline", "stop", "off", "rename", "message", "budget"] as const;
type Act = "allow" | "allow again" | (typeof OTHERS)[number];

/** `below(6)` is a number from 0 to 5. */
function dice(seed: number) {
  let state = seed;
  return (limit: number) => {
    state = (state * 16_807) % 2_147_483_647;
    return state % limit;
  };
}
type Dice = ReturnType<typeof dice>;

const shuffled = <T>(below: Dice, items: ReadonlyArray<T>) =>
  items
    .map((item) => ({ item, at: below(1_000_000) }))
    .toSorted((one, other) => one.at - other.at)
    .map(({ item }) => item);

function planOf(below: Dice) {
  const others = shuffled(below, OTHERS).slice(0, below(4));
  return {
    /** Whether the model is about to make the same call again. */
    isRepeated: below(2) === 0,
    allowance: ALLOWANCES[below(3)],
    acts: shuffled<Act>(below, ["allow", "allow again", ...others]).map((act) => ({
      act,
      after: below(30),
    })),
  };
}

/** What can have become of the call. Null when nobody allowed it. */
function possible(state: string | undefined, acts: Array<Act>) {
  if (state === "declined") {
    return [null];
  }
  return acts.includes("off") || acts.includes("rename")
    ? [false]
    : acts.includes("stop")
      ? [true, false]
      : [true];
}

/** People do several things at once while the model writes. */
async function play({ isRepeated, allowance, acts }: ReturnType<typeof planOf>) {
  const { ask, agentId, setRule, workspaceId } = await team();
  await setRule("ask", "on", agentId, "edit_page");
  const { id: pageId } = await addPage(owner, workspaceId, { title: "Report", body: "Draft" });
  const words = randomUUID();
  const same = calls({ name: "edit_page", input: { pageId, edits: [{ old: "", new: words }] } });
  const target = await ask(same);
  const card = await onlyCard(target);
  const held = holdAnswer(words);
  await say(owner, target, isRepeated ? same : "How is it going?");
  await held.entered;

  const accept = () => allow(owner, target, card, allowance);
  const does: Record<Act, () => Promise<object | null | void>> = {
    allow: accept,
    "allow again": accept,
    decline: () => decide(jay, target, card, { decision: "decline", reason: "Changed plans" }),
    stop: () => stop(jay, target),
    off: () => setRule("off", "ask", agentId, "edit_page"),
    rename: () =>
      owner.ask(
        endpoints.savePage,
        { workspaceId, pageId },
        { title: "New report", body: "Draft", baseRevision: 1 },
      ),
    message: () => say(jay, target, "Another question"),
    budget: () => setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 }),
  };
  try {
    await Promise.all(
      acts.map(async ({ act, after }) => {
        await sleep(after);
        await does[act]();
      }),
    );
  } finally {
    held.release();
  }

  const status = await vi.waitFor(
    async () => {
      const { run } = await read(owner, target);
      expect(["complete", "paused", "stopped"]).toContain(run.status);
      return run.status;
    },
    { timeout: 30_000, interval: 100 },
  );
  await setBudget(owner, workspaceId, null);
  if (status !== "complete") {
    await say(owner, target, status === "paused" ? null : "Go on.");
  }
  await untilRun(owner, target, "complete");

  const { requests, log } = await stored(workspaceId);
  const { state, isDone } = requests.find(({ id }) => id === card.id) ?? {};
  const about = (kind: string) =>
    log.filter((it) => it.kind === kind && JSON.stringify(it.content).includes(card.id));
  expect(["allowed", "declined"]).toContain(state);
  expect(about("decided")).toHaveLength(1);
  expect(about("made")).toHaveLength(state === "allowed" ? 1 : 0);
  expect(
    possible(
      state,
      acts.map(({ act }) => act),
    ),
  ).toContain(isDone);
  const { body } = await owner.ask(endpoints.page, { workspaceId, pageId }, null);
  expect(body).toBe(isDone ? `Draft\n${words}` : "Draft");
  // The model knows how it ended.
  const last = JSON.stringify(requestsAbout(words).at(-1)?.body);
  expect(last).toContain(state === "allowed" ? "allowed call 1 in step 2" : "Changed plans");
}

it("makes a call once at most, whatever people do meanwhile", { timeout: 180_000 }, async () => {
  const below = dice(SEED);
  for (let round = 1; round <= ROUNDS; round += 1) {
    const plan = planOf(below);
    await expect(
      play(plan),
      `Seed ${SEED}, round ${round}: ${JSON.stringify(plan)}`,
    ).resolves.toBeUndefined();
  }
});

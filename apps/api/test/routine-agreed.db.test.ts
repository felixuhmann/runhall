import { beforeAll, describe, expect, it } from "vite-plus/test";
import { say, stored, untilRun, work } from "./harness.ts";
import {
  allow,
  askFirst,
  cardOf,
  FRIDAY,
  office,
  onceIn,
  PLAIN,
  remove,
  routineOf,
  save,
  tell,
  told,
} from "./routines.ts";
import { add, dismiss, NAME, propose, routinesOf, suggestion } from "./suggestions.ts";

// When a person says yes in words to what an agent proposed.

beforeAll(async () => {
  await work();
  await work();
});

describe.concurrent("a yes in words", () => {
  it("adds what someone agrees to in words, and the card says so", async () => {
    const at = await office();
    const { id, target } = await propose(at.jay, at);
    const call = save({ name: NAME, instruction: PLAIN, when: [FRIDAY] });
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([call])}`);
    await untilRun(at.jay, target, "complete");
    await expect(told(at.jay, target)).resolves.toMatchObject([
      { did: "created", routine: { id } },
    ]);
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({
      state: "added",
      settledBy: { id: at.jay.id },
    });
  });

  const YES = save({ name: NAME, instruction: PLAIN, when: [FRIDAY] });

  it("adds nothing twice when someone presses Add while a yes in words waits for approval", async () => {
    const at = await office();
    await askFirst(at, "save_routine");
    const { id, target } = await propose(at.jay, at);
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.jay, target, "complete");
    const card = await cardOf(at.jay, target);
    await add(at.jay, at, id);
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    const { log } = await stored(at.workspaceId);
    expect(JSON.stringify(log)).toContain(`so the routine is there: <routine:${id}>`);
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
  });

  it("saves nothing for an approval whose suggestion was added and deleted meanwhile", async () => {
    const at = await office();
    await askFirst(at, "save_routine");
    const { id, target } = await propose(at.jay, at);
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.jay, target, "complete");
    const card = await cardOf(at.jay, target);
    await add(at.jay, at, id);
    await remove(at.jay, at, id);
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);
  });

  it("adds what someone allows, also when it was dismissed while that waited", async () => {
    const at = await office();
    await askFirst(at, "save_routine");
    const { id, target } = await propose(at.jay, at);
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.jay, target, "complete");
    const card = await cardOf(at.jay, target);
    await dismiss(at.jay, at, id);
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({ state: "added" });
  });

  it("adds nothing twice when Add comes just before a yes in words, or with it", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at);
    await add(at.jay, at, id);
    const [late] = await tell(at.jay, at, [YES]);
    expect(late).toMatchObject({ routine: null });
    expect(late?.text).toContain(`so the routine is there: <routine:${id}>`);
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
    // After it was deleted, the same words add a new one.
    await remove(at.jay, at, id);
    const [anew] = await tell(at.jay, at, [YES]);
    expect(anew?.routine?.id).not.toBe(id);
    const other = await office();
    const both = await propose(other.jay, other);
    await Promise.all([add(other.jay, other, both.id), tell(other.jay, other, [YES])]);
    await expect(routinesOf(other.jay, other)).resolves.toMatchObject([{ id: both.id }]);
  });

  it("means one that answers in its thread only there", async () => {
    const at = await office();
    const when = [onceIn(60)];
    const { id, target } = await propose(at.jay, at, { when });
    const yes = save({ name: NAME, instruction: PLAIN, when });
    const [elsewhere] = await tell(at.jay, at, [yes]);
    expect(elsewhere).toMatchObject({ did: "created" });
    expect(elsewhere?.routine?.id).not.toBe(id);
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({ state: "open" });
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([yes])}`);
    await untilRun(at.jay, target, "complete");
    await expect(told(at.jay, target)).resolves.toMatchObject([{ routine: { id } }]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      answersIn: target.conversationId,
    });
  });

  it("stays settled when whoever added it has the routine alone", async () => {
    const at = await office();
    const { id, target } = await propose(at.jay, at, {}, { shared: true });
    await add(at.jay, at, id, { isShared: false });
    await say(at.mira, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.mira, target, "complete");
    const [change] = await told(at.mira, target);
    expect(change).toMatchObject({ routine: null });
    expect(change?.text).toContain("Someone added this suggestion of yours already.");
    expect(change?.text).not.toContain(id);
    await expect(routinesOf(at.mira, at)).resolves.toEqual([]);
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
  });
});

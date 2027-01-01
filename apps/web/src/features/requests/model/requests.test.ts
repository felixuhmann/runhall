import { describe, expect, it } from "vite-plus/test";
import { card, decided, mira, task, top } from "./requests.fixtures.ts";
import { choiceOf, isCounted, mergeRequests, stepIn } from "./requests.ts";

describe("a card", () => {
  it("never opens again when older news arrives late", () => {
    const allowed = decided({ state: "allowed", allowance: "once" });
    expect(mergeRequests([allowed], [card()])).toEqual([allowed]);
    expect(mergeRequests([card()], [allowed])).toEqual([allowed]);
    const done = { ...allowed, result: "Handed over." };
    expect(mergeRequests([allowed], [done])).toEqual([done]);
  });

  it("stands under the step that asked, and above that where the work was handed over", () => {
    expect(stepIn(card(), task)).toBe(2);
    expect(stepIn(card(), top)).toBe(7);
    expect(stepIn(card({ threads: [] }), top)).toBeUndefined();
  });
});

describe("a decision", () => {
  const no = { decision: "decline", reason: "Not now" } as const;
  const yes = { decision: "allow", allowance: "once" } as const;

  it("counts only when the card has it from this person", () => {
    const declined = decided({ state: "declined", reason: "Not now" });
    expect(isCounted(declined, mira.id, no)).toBe(true);
    expect(isCounted(declined, mira.id, { ...no, reason: "Never" })).toBe(false);
    expect(isCounted(declined, mira.id, yes)).toBe(false);
    expect(isCounted(declined, top, no)).toBe(false);
    const answered = decided({ kind: "question", state: "answered", answers: ["May"] });
    expect(isCounted(answered, mira.id, { decision: "answer", answers: ["May"] })).toBe(true);
    expect(isCounted(answered, mira.id, { decision: "answer", answers: ["June"] })).toBe(false);
  });
});

const press = (key: string, more = {}) => ({
  key,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...more,
});

describe("the keys of a question", () => {
  it("pick a choice once, and only one that is there", () => {
    const choices = ["May", "June"];
    expect(choiceOf(press("2"), choices)).toBe("June");
    expect(choiceOf(press("3"), choices)).toBeUndefined();
    expect(choiceOf(press("Enter"), choices)).toBeUndefined();
    expect(choiceOf(press("1", { repeat: true }), choices)).toBeUndefined();
    expect(choiceOf(press("1", { metaKey: true }), choices)).toBeUndefined();
  });
});

import { describe, expect, it } from "vite-plus/test";
import { card, decided, task, top } from "./requests.fixtures.ts";
import { mergeRequests, stepIn } from "./requests.ts";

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

import { describe, expect, it } from "vite-plus/test";
import { continuing } from "./use-completion.ts";

describe("a suggestion", () => {
  it.each([
    ["The launch moved", " because it was late.\n", " because it was late."],
    ["The launch mov", "ed.", "ed."],
    ["The launch ", " moved.", "moved."],
    ["The launch.\n", "\nIt moved\nagain.", "It moved again."],
    ["The launch", " \n", ""],
  ])("continues %j", (before, text, shown) => {
    expect(continuing(before, text)).toBe(shown);
  });
});

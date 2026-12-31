import { expect, it } from "vite-plus/test";
import { describeUsed } from "@/lib/messages";

it.each([
  [{ usd: 0.000625, tokens: 125, isAtLeast: false }, "Used $0.000625."],
  [{ usd: 1.5, tokens: 125, isAtLeast: true }, "Used at least $1.50."],
  [{ usd: null, tokens: 12_345, isAtLeast: false }, "Used 12,345 tokens."],
  [{ usd: null, tokens: 0, isAtLeast: true }, "The model did not report what this used."],
  [{ usd: null, tokens: 0, isAtLeast: false }, null],
])("says that %o was used", (used, text) => {
  expect(describeUsed(used)).toBe(text);
});

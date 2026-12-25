import { expect, it } from "vite-plus/test";
import { describeUsed, formatAgo } from "./messages.ts";

it.each([
  [{ usd: 0.000625, tokens: 125, isAtLeast: false }, "Used $0.000625."],
  [{ usd: 1.5, tokens: 125, isAtLeast: true }, "Used at least $1.50."],
  [{ usd: null, tokens: 12_345, isAtLeast: false }, "Used 12,345 tokens."],
  [{ usd: null, tokens: 0, isAtLeast: true }, "The model did not report what this used."],
  [{ usd: null, tokens: 0, isAtLeast: false }, null],
])("says that %o was used", (used, text) => {
  expect(describeUsed(used)).toBe(text);
});

it.each([
  [-5, "just now"],
  [59, "just now"],
  [60, "1 minute ago"],
  [2 * 3600, "2 hours ago"],
  [47 * 3600, "1 day ago"],
  [15 * 24 * 3600, "2 weeks ago"],
  [800 * 24 * 3600, "2 years ago"],
])("says that %i seconds have passed", (seconds, text) => {
  const instant = "2026-12-25T10:00:00.000Z";
  expect(formatAgo(instant, Date.parse(instant) + seconds * 1000)).toBe(text);
});

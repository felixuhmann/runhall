import { expect, it } from "vite-plus/test";
import { barsOf } from "./plan-usage.rules.ts";
import { costOf, readPrices } from "./prices.rules.ts";

const tokens = { input: 0, cacheRead: 0, cacheWrite: 0, cacheWriteHour: 0, output: 0 };

it("has a bar for each hour of a day, and for each day in UTC", () => {
  const now = new Date("2026-03-01T00:30:00.000Z");
  const day = barsOf("24h", now);
  expect(day.starts).toHaveLength(24);
  expect(day.since.toISOString()).toBe("2026-02-28T01:00:00.000Z");
  expect(day.starts.at(-1)?.toISOString()).toBe("2026-03-01T00:00:00.000Z");
  const week = barsOf("7d", now);
  expect(week.starts.map((it) => it.toISOString().slice(5, 10))).toEqual([
    "02-23",
    "02-24",
    "02-25",
    "02-26",
    "02-27",
    "02-28",
    "03-01",
  ]);
});

it("takes the price of each kind of token, for an exact name at its own maker", () => {
  const prices = readPrices({
    sample_spec: { litellm_provider: "one of the providers", input_cost_per_token: 0 },
    "claude-sonnet-5-6": {
      litellm_provider: "anthropic",
      input_cost_per_token: 0.25,
      output_cost_per_token: 1,
      cache_read_input_token_cost: 0.125,
      cache_creation_input_token_cost: 0.5,
      cache_creation_input_token_cost_above_1hr: 0.75,
    },
    "gpt-5.2": { litellm_provider: "openai", input_cost_per_token: 0.5, output_cost_per_token: 1 },
    "claude-other": {
      litellm_provider: "bedrock",
      input_cost_per_token: 1,
      output_cost_per_token: 1,
    },
    "gpt-new": { litellm_provider: "openai", input_cost_per_token: "unknown" },
    "gpt-absurd": {
      litellm_provider: "openai",
      input_cost_per_token: 1e308,
      output_cost_per_token: 1,
    },
  });
  expect([...prices.keys()]).toEqual(["claude-sonnet-5-6", "gpt-5.2"]);
  const used = { input: 100, cacheRead: 1000, cacheWrite: 10, cacheWriteHour: 5, output: 7 };
  expect(costOf(used, prices.get("claude-sonnet-5-6"))).toEqual({
    cost: 25 + 125 + 5 + 3.75 + 7,
    saved: 125,
  });
  expect(costOf({ ...tokens, cacheRead: 2, cacheWriteHour: 1 }, prices.get("gpt-5.2"))).toEqual({
    cost: 1.5,
    saved: 0,
  });
  // Unknown is not the same as free.
  expect(costOf(used, prices.get("claude-sonnet"))).toEqual({ cost: null, saved: null });
});

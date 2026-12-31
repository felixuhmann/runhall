import { expect, it } from "vite-plus/test";
import { MODEL_NAME_LIMIT } from "@company/shared";
import { countingUsage } from "./usage.ts";

it("cuts the name of a model to what Runhall takes", () => {
  const said: Array<unknown> = [];
  const add = countingUsage((models) => said.push(models));
  const tokens = { input: 1, cacheRead: 0, cacheWrite: 0, cacheWriteHour: 0, output: 2 };
  const model = "m".repeat(MODEL_NAME_LIMIT);
  add("1", `${model}-one`, tokens);
  add("2", `${model}-two`, tokens);
  expect(said.at(-1)).toEqual([{ model, ...tokens, input: 2, output: 4 }]);
});

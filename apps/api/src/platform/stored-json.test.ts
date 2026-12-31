import { expect, it } from "vite-plus/test";
import { isStorable } from "./stored-json.ts";

it.each([
  [{ pattern: "a\0" }, false],
  [{ properties: { "a\0": {} } }, false],
  [{ enum: ["\ud83d"] }, false],
  // The letters of an escape in a pattern, and a whole emoji.
  [{ pattern: String.raw`^[^\u0000]+$`, enum: ["📬", 1, null] }, true],
])("tells what PostgreSQL would not keep as it is: %j", (content, fits) => {
  expect(isStorable(content)).toBe(fits);
});

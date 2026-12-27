import { expect, it } from "vite-plus/test";
import { inOrder } from "./threads.ts";

const threads = (...ids: Array<string>) => ids.map((id) => ({ id }));

it.each([
  ["the newest first when nothing is held", null, ["c", "a", "b"]],
  ["in the order that is held", ["a", "b", "c"], ["a", "b", "c"]],
  ["without those that are gone", ["a", "x", "b", "c"], ["a", "b", "c"]],
  ["with those that came since at the end", ["b", "a"], ["b", "a", "c"]],
])("lists threads %s", (_, held, order) => {
  expect(inOrder(threads("c", "a", "b"), held)).toEqual(threads(...order));
});

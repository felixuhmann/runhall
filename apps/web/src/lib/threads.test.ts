import { expect, it } from "vite-plus/test";
import { inOrder } from "./threads.ts";

const threads = (...ids: Array<string>) => ids.map((id) => ({ id }));

it.each([
  ["the newest first when nothing is held", null, ["c", "a", "b"]],
  ["in the order that is held", ["a", "b", "c"], ["a", "b", "c"]],
  ["with an empty place where one left", ["a", "x", "b", "c"], ["a", null, "b", "c"]],
  ["with those that came since at the end", ["b", "a"], ["b", "a", "c"]],
])("lists threads %s", (_, held, order) => {
  const shown = inOrder(threads("c", "a", "b"), held);
  expect(shown.map(({ thread }) => thread?.id ?? null)).toEqual(order);
});

it("holds no place once every thread left", () => {
  expect(inOrder([], ["a", "b"])).toEqual([]);
});

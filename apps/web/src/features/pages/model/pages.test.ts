import { describe, expect, it } from "vite-plus/test";
import { addressFrom, linkedPageId } from "./address.ts";
import { isBelow, moveTo, pagesAbove, pageTree, withMoved } from "./tree.ts";
import type { PageNode, Side } from "./tree.ts";

const HOME = "00000000-0000-4000-8000-000000000000";
const OTHER = "11111111-1111-4111-8111-111111111111";

const page = (id: string, title: string, parentId: string | null = null) => ({
  id,
  title,
  parentId,
  restricted: false,
});

describe("the page tree", () => {
  const pages = [
    page(HOME, "Home"),
    page("a", "A"),
    page("b", "B"),
    page("b1", "B1", "b"),
    page("b2", "B2", "b"),
    page("orphan", "Below a hidden page", "hidden"),
  ];
  const shape = (nodes: Array<PageNode>): Array<unknown> =>
    nodes.map(({ id, children }) => (children.length > 0 ? [id, ...shape(children)] : id));

  it("keeps the order, and shows a page without a visible parent at the top level", () => {
    expect(shape(pageTree(pages))).toEqual([HOME, "a", ["b", "b1", "b2"], "orphan"]);
  });

  it("names the pages above another", () => {
    expect(pagesAbove(pages, "b1").map(({ id }) => id)).toEqual(["b", "b1"]);
    expect(pagesAbove(pages, "hidden")).toEqual([]);
    expect([isBelow(pages, "b1", "b"), isBelow(pages, "b", "b1")]).toEqual([true, false]);
  });

  it.each<[string, string, Side, Array<unknown>]>([
    ["a", "b", "inside", [HOME, ["b", "b1", "b2", "a"]]],
    ["a", "b", "first", [HOME, ["b", "a", "b1", "b2"]]],
    ["a", "b", "after", [HOME, ["b", "b1", "b2"], "a"]],
    ["a", "b2", "before", [HOME, ["b", "b1", "a", "b2"]]],
    ["b", "a", "before", [HOME, ["b", "b1", "b2"], "a"]],
    ["b2", "b1", "before", [HOME, "a", ["b", "b2", "b1"]]],
    ["b1", "b2", "after", [HOME, "a", ["b", "b2", "b1"]]],
    ["b1", "a", "inside", [HOME, ["a", "b1"], ["b", "b2"]]],
    ["b1", HOME, "before", [HOME, "b1", "a", ["b", "b2"]]],
    ["b1", HOME, "after", [HOME, "b1", "a", ["b", "b2"]]],
    ["b1", HOME, "inside", [[HOME, "b1"], "a", ["b", "b2"]]],
  ])("drops %s on %s, %s", (dropped, targetId, side, expected) => {
    const listed = pages.filter(({ id }) => id !== "orphan");
    const move = moveTo(listed, HOME, dropped, { targetId, side });
    expect(shape(pageTree(withMoved(listed, HOME, move)))).toEqual(expected);
  });
});

it("links to a page only by its whole ID", () => {
  expect(linkedPageId(`page:${OTHER.toUpperCase()}`)).toBe(OTHER);
  expect(linkedPageId("page:../../settings")).toBeUndefined();
  expect(linkedPageId(`page:${OTHER}/edit`)).toBeUndefined();
});

it("completes a typed address and knows when there is none", () => {
  expect(addressFrom(" https://a.test/x ")).toBe("https://a.test/x");
  expect(addressFrom("a.test/x?y#z")).toBe("https://a.test/x?y#z");
  expect(addressFrom("mira@forma.example")).toBe("mailto:mira@forma.example");
  for (const text of [
    "",
    "refunds",
    "two words.test",
    "javascript:alert(1)",
    "/settings",
    "v1.2",
  ]) {
    expect(addressFrom(text)).toBeUndefined();
  }
});

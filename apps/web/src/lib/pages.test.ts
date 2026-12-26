import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vite-plus/test";
import { Markdown } from "../components/markdown.tsx";
import {
  addressFrom,
  isWithin,
  linkedPageId,
  linkToPage,
  moveTo,
  pagesAbove,
  pageTree,
  withMoved,
} from "./pages.ts";
import type { PageNode, Side } from "./pages.ts";

const HOME = "00000000-0000-4000-8000-000000000000";
const OTHER = "11111111-1111-4111-8111-111111111111";

const render = (text: string) =>
  renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(Markdown, { workspaceId: HOME, text })),
  );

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
    expect([isWithin(pages, "b1", "b"), isWithin(pages, "b", "b1")]).toEqual([true, false]);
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

describe("a link to a page", () => {
  it.each(["Refunds", "a [b](c) ![d] `e` *f* _g_ <h> ~~i~~ &amp; \\ ] j|k", "www.example.com"])(
    "shows the title %j and opens the page",
    (title) => {
      const html = render(linkToPage(OTHER, title));
      const text = createElement("a", null, title);
      expect(html).toContain(renderToStaticMarkup(text).slice("<a>".length));
      expect(html.match(/<a /gu)).toHaveLength(1);
      expect(html).toContain(`href="/w/${HOME}/brain/${OTHER}"`);
    },
  );

  it("needs a whole page ID", () => {
    expect(linkedPageId(`page:${OTHER.toUpperCase()}`)).toBe(OTHER);
    expect(linkedPageId("page:../../settings")).toBeUndefined();
    expect(linkedPageId(`page:${OTHER}/edit`)).toBeUndefined();
  });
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

describe("rendered Markdown", () => {
  it("links only to the web, email and pages", () => {
    for (const address of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,x",
      "/api/me",
      "//example.com",
      "../settings",
      "ftp://example.com",
      "page:nope",
    ]) {
      const html = render(`[words](${address})`);
      expect({ address, isPlain: html.includes("<p>words</p>") }).toEqual({
        address,
        isPlain: true,
      });
    }
    for (const address of ["https://example.com/", "http://example.com/", "mailto:a@example.com"]) {
      expect(render(`[words](${address})`)).toContain(`href="${address}"`);
    }
  });

  it("never loads an image or runs HTML", () => {
    const html = render(
      [
        "![A chart](https://example.com/chart.png)",
        "![Two][image]",
        "<img src=https://example.com/raw.png>",
        "<script>alert(1)</script>",
        "",
        "[image]: https://example.com/two.png",
      ].join("\n\n"),
    );
    expect(html).not.toMatch(/<(?:img|script|picture|link|iframe)/u);
    expect(html).toContain('href="https://example.com/chart.png"');
    expect(html).toContain("A chart");
    expect(html).toContain("&lt;script&gt;");
  });

  it("keeps its headings below the title of the page", () => {
    const html = render("# One\n\n## Two\n\n###### Six");
    expect(html).toContain("<h2>One</h2>");
    expect(html).toContain("<h3>Two</h3>");
    expect(html).toContain("<h6>Six</h6>");
    expect(html).not.toContain("<h1");
  });
});

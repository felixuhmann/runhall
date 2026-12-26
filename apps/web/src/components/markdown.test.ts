import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vite-plus/test";
import { Markdown } from "./markdown.tsx";

const render = (text: string) =>
  renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(Markdown, { workspaceId: "w", text })),
  );

describe("rendered Markdown", () => {
  it("opens a page of the workspace by its ID", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const html = render(`[Launch plan](page:${id})`);
    expect(html).toContain(`href="/w/w/brain/${id}"`);
    expect(html).toContain(">Launch plan</a>");
  });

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

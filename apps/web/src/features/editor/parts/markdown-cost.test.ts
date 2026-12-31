import { PAGE_BODY_LENGTH, isQuickToRender } from "@company/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vite-plus/test";
import { Markdown } from "./markdown.tsx";

const long = (unit: string) => unit.repeat(PAGE_BODY_LENGTH / unit.length);
const lines = (count: number, line: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => line(index)).join("\n");

/** Fails when it takes long. Only parsing can show that some of these texts are quick. */
function show(text: string) {
  const start = process.threadCpuUsage();
  const shown = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(Markdown, { workspaceId: "w", text })),
  );
  // Microseconds. The slowest of them takes about one second.
  expect(process.threadCpuUsage(start).user).toBeLessThan(3_000_000);
  return shown;
}

describe("text that would freeze or crash the page", () => {
  it.each(
    Object.entries({
      "nested quotes": ">".repeat(5000) + " x",
      "a list nested 3,000 levels deep":
        "- ".repeat(1500) + "a\n" + " ".repeat(3000) + "- ".repeat(1500),
      "a list nested by indentation": lines(300, (level) => " ".repeat(level * 2) + "- a"),
      "a list nested by tabs": lines(400, (level) => "\t".repeat(level / 2) + "- a"),
      "nested numbered lists": "1. ".repeat(5000) + "a",
      "nested footnotes": long("[^1]: "),
      "asterisks around a letter": "*".repeat(50_000 - 1) + "a" + "*".repeat(50_000),
      underscores: "_".repeat(50_000 - 1) + "a" + "_".repeat(50_000),
      "emphasis that only ends": long("a* "),
      "emphasis across lines": long("a*\n"),
      strikethrough: long("a~ "),
      brackets: "[".repeat(50_000),
      "closed brackets": "[".repeat(50_000 - 1) + "a" + "]".repeat(50_000),
      "closing brackets": long("]"),
      "links in links": "[".repeat(20_000) + "a" + "](b)".repeat(19_000),
      "images in images": "![".repeat(16_000) + "a" + "](b)".repeat(16_000),
      "HTML comments without an end": "x" + "<!--".repeat(24_000),
      "HTML instructions without an end": "x" + "<?a".repeat(33_000),
      "code without an end": "x" + "\\``` ".repeat(19_000),
      "short rows of a wide table":
        "|a".repeat(300) + "\n" + "|-".repeat(300) + "\n" + "|\n".repeat(40_000),
      "thousands of headings": long("a\n=\n"),
      "thousands of quotes": long("> a\n\n"),
      "many short nested lists": ("- ".repeat(50) + "a\n").repeat(900),
      "an address that ends in dots": "https://a.example/" + ".".repeat(16_000) + "x",
      "an address that ends in entities": "https://a.example/" + "&amp;".repeat(3200) + "x",
      "marks between spaces that look empty": long("a*\n\u00a0\n"),
    }),
  )("is found before parsing %s", (_, text) => {
    expect(text.length).toBeLessThanOrEqual(PAGE_BODY_LENGTH);
    expect(isQuickToRender(text)).toBe(false);
  });

  it("is shown as written", () => {
    expect(show(">".repeat(5000) + " x")).toContain("too complex to show");
  });

  it.each(
    Object.entries({
      "opening angle brackets": long("<"),
      tags: long("<a "),
      "tags on their own lines": long("<b>\n\n"),
      "attributes without an end": "x" + long('<a b="').slice(1),
      backticks: long("`"),
      "backticks of growing length": lines(400, (length) => "`".repeat(length + 1)),
      "one long address": "https://" + "a".repeat(90_000),
      "an address of dots": "www." + "a.".repeat(45_000),
      addresses: long("www.a.example "),
      "email addresses": long("a@b.example "),
      "half an email address": long("a."),
      "a wide table": "|a".repeat(5000) + "\n" + "|-".repeat(5000) + "\n" + "|a".repeat(5000),
      pipes: long("|"),
      "hard spaces": "a" + " ".repeat(90_000) + "b",
      "empty lines": long("\n"),
    }),
  )("is quick or shown as written for %s", (_, text) => {
    expect(show(text)).not.toBe("");
  });
});

describe("an ordinary text", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it.each(
    Object.entries({
      "a long report": long(
        "## Part\n\nWe *launched* the **new** [checkout](https://example.com/a_b) with `code`.\n\n> Quoted\n\n",
      ),
      "a list of 1,200 linked pages": lines(
        1200,
        (index) => `- [ ] **Item ${index}** see [this](page:${id})`,
      ),
      "a long numbered list": lines(400, (index) => `${index + 1}. **Step** with [a link](b)`),
      "a table with links":
        "| Name | Link |\n| - | - |\n" + lines(400, (row) => `| **${row}** | [a](b) |`),
      "a large plain table":
        "| a | b | c | d | e |\n|-|-|-|-|-|\n" +
        lines(1500, () => "| one | two | three | four | five |"),
      "nested lists": lines(1000, (index) => "  ".repeat(index % 8) + "- An item of some length"),
      "a long block of code":
        "```ts\n" +
        lines(900, (index) => (index % 40 ? "  const [a, b] = read(rows[0]);" : "")) +
        "\n```",
    }),
  )("is formatted when it is %s", (_, text) => {
    expect(text.length).toBeLessThanOrEqual(PAGE_BODY_LENGTH);
    expect(show(text)).not.toContain("too complex to show");
  });
});

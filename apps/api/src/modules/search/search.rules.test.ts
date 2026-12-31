import { describe, expect, it } from "vite-plus/test";
import { termsOf } from "./search.rules.ts";
import { snippetOf } from "./snippet.rules.ts";

const short = (query: string) =>
  termsOf(query).terms.map(
    ({ unit, word, isQuoted, isBeginning, isExcluded }) =>
      `${unit}${isExcluded ? "-" : ""}${isQuoted ? '"' : ""}${word}${isBeginning ? "*" : ""}`,
  );

describe("a query", () => {
  it("is its words, of which the last may be unfinished", () => {
    expect(short("Harbor launch post")).toEqual(["1Harbor", "2launch", "3post*"]);
    expect(short("Why was it late?")).toEqual(["1Why", "2was", "3it", "4late?"]);
    expect(short("price Price x")).toEqual(["1price", "2x"]);
  });

  it("can quote words, leave some out and name alternatives", () => {
    expect(short('"wet test" lumo or ferrand -motor')).toEqual([
      '1"wet test',
      "2lumo",
      "2ferrand",
      "3-motor",
    ]);
    expect(short('-"wet test" brake')).toEqual(['1-"wet test', "2brake*"]);
    expect(termsOf('"wet test" lumo or ferrand -motor').said).toBe("wet test lumo ferrand");
  });

  it("means signs as such where they are no operators", () => {
    expect(short("BIL-42 -5 4,890")).toEqual(["1BIL-42", "2-5", "34,890"]);
    expect(short("112")).toEqual(["1112"]);
    expect(short("or")).toEqual(["1or*"]);
    expect(short("this or")).toEqual(["1this", "2or*"]);
    expect(short('"wet te')).toEqual(["1wet", "2te*"]);
  });
});

const marked = (text: string, found: Array<string>, length = 240) =>
  snippetOf(text, found, length)
    .map(({ text: part, hit }) => (hit ? `[${part}]` : part))
    .join("");

describe("a snippet", () => {
  it("marks whole words in plain text", () => {
    expect(
      marked(
        "# Terms\n\nPay **invoices** on [time](https://example.test), an `invoice` a day. <page:1>",
        ["invoices", "invoice"],
      ),
    ).toBe("Terms Pay [invoices] on time, an [invoice] a day.");
    expect(marked("Asks <company:1>, <contact:2>, <deal:3> and <routine:4> to pay.", ["pay"])).toBe(
      "Asks , , and to [pay].",
    );
    expect(marked("| Part | Time |\n| - | - |\n| Motors | 14 weeks |", ["motors"])).toBe(
      "| Part | Time | | [Motors] | 14 weeks |",
    );
    expect(marked("Tracked as BIL-42, not 421.", ["BIL", "-42"])).toBe(
      "Tracked as [BIL]-[42], not 421.",
    );
    expect(marked("a (b) c", ["(b)"])).toBe("a ([b]) c");
  });

  it("shows where most of the words stand, between whole words", () => {
    const filler = "some common words ".repeat(30);
    const text = `${filler}a walrus ${filler}the walrus sleeps deep ${filler}`;
    const snippet = marked(text, ["walrus", "sleeps"], 120);
    expect(snippet).toContain("the [walrus] [sleeps] deep");
    expect(snippet.length).toBeLessThan(130);
    expect(snippet).toMatch(/^(?:some|common|words) .* (?:some|common|words)$/u);
  });

  it("is the beginning when no word was found", () => {
    expect(marked("One two three four", [], 9)).toBe("One two");
    expect(marked("", ["one"])).toBe("");
  });
});

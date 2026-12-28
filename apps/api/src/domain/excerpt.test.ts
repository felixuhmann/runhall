import { expect, it } from "vite-plus/test";
import { excerptOf } from "./excerpt.ts";

it.each([
  ["words", "The bank waits for us.", 8, "The bank…"],
  ["a text that fits", "**Bank**", 8, "**Bank**"],
  ["bold", "See **the bank today** now", 12, "See **the ba…**"],
  ["bold behind its last word", "See **the** now", 10, "See **the**…"],
  ["the beginning of bold", "See **the bank** now", 6, "See…"],
  ["code in bold", "**Run `pnpm install` now**", 13, "**Run `pnpm i…`**"],
  ["stars in code", "Run `a **b** c` now", 10, "Run `a **b…`"],
  ["code of several lines", "Do:\n\n```sh\none\ntwo\n```\nDone", 14, "Do:\n\n```sh\none…\n```"],
  [
    "the words of a link",
    "Ask [the whole bank](https://a.example) now",
    12,
    "Ask [the who…](https://a.example)",
  ],
  [
    "the address of a link",
    "Ask [Ana](https://a.example) now",
    14,
    "Ask [Ana](https://a.example)…",
  ],
  ["behind code of several lines", "```\none\n```\nDone", 12, "```\none\n```\n…"],
  ["the beginning of a line in a list", "- One\n- Two", 8, "- One…"],
  ["a link without words", "See <issue:12> and more", 10, "See…"],
  ["italics that end with bold", "*It is **so late***, yes", 13, "*It is **so l…***"],
  ["what looks like a mark", "2 * 3 and snake_case_name and more", 22, "2 * 3 and snake_case_n…"],
  ["an escaped mark", String.raw`\*Not this* and more`, 9, String.raw`\*Not thi…`],
  ["an emoji", "Done 👍 today", 6, "Done…"],
])("cuts %s", (_, text, length, excerpt) => {
  expect(excerptOf(text, length)).toBe(excerpt);
});

it("is quick with a long text of marks", () => {
  const start = performance.now();
  for (const marks of ["*a ", "`a ", "[a", "<a", "```\n"]) {
    excerptOf(marks.repeat(30_000));
  }
  expect(performance.now() - start).toBeLessThan(1000);
});

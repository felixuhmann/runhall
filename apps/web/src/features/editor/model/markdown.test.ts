import { getSchema } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vite-plus/test";
import { readMarkdown } from "./read-markdown.ts";
import { schemaExtensions } from "./schema.ts";
import { toMarkdown, writeMarkdown } from "./write-markdown.ts";

const schema = getSchema(schemaExtensions);
const read = (text: string) => readMarkdown(schema, text)!;
const paragraph = (text: string) => schema.nodes.paragraph!.create(null, schema.text(text));

/** Saves the text after a person changed one of its blocks, or added one when none is given. */
function edit(text: string, change: (blocks: Array<Node>) => Array<Node>) {
  const source = read(text);
  return writeMarkdown(source, source.doc.type.create(null, change([...source.doc.children])));
}

const parser = unified().use(remarkParse).use(remarkGfm);
/** What a text means, without where it stands and how it was laid out. */
const meaning = (text: string) =>
  JSON.parse(
    JSON.stringify(parser.parse(text), (key, value: unknown) =>
      key === "position" ? undefined : value,
    ),
  ) as unknown;

const ID = "0b7c8f3e-3f0b-4a0e-9b1c-2f0d8a1b2c3d";
const PAGE = `page:${ID}`;

/** The editor has a block or a mark for everything in these. */
const modelled = {
  headings: "# A\n\n## B\n\n### C\n\n#### D\n\n##### E\n\n###### F",
  marks: "**bold** *it* ~~del~~ `co*de` **_both_** a\\*b\\*c 1 < 2 && 3 > 2 snake_case_name",
  "code in marks": "**`bold code`** [`linked`](https://a.example)",
  links: `See [Launch plan](${PAGE}) and <https://a.example/x?y=1&z=2>.\n\n[t](https://e.example "Title")`,
  "a link that follows its page": `Read <${PAGE}> and **<${PAGE}>**.\n\n- <${PAGE}>`,
  "a link that follows its issue":
    "Read <issue:12> and **<issue:7>**.\n\n- <issue:12>\n- [FOR-12 Checkout](issue:12)",
  "a link that follows its routine": `Ask for <routine:${ID}> or [the summary](routine:${ID}).`,
  "a link that follows its company, contact or deal": `Ask <company:${ID}> and **<contact:${ID}>**.\n\n- <deal:${ID}>\n- [Portal](deal:${ID})`,
  "unsafe links": "[a](javascript:alert) [b](/api/me)",
  bullets: "- a\n  - b\n    - c\n- d",
  numbers: "1. one\n2. two\n   1. deep\n3. three",
  "a later start": "5. five\n6. six",
  "a loose list": "- a\n\n  second paragraph\n\n- b",
  "a list with code": "- a\n\n  ```ts\n  x\n  ```\n\n- b",
  "a list with a table": "- a\n\n  | x |\n  | - |\n  | y |",
  tasks: "- [ ] open\n- [x] done\n  - [ ] sub",
  "tasks in numbers": "1. [x] a\n2. b",
  "empty items": "- a\n-\n- b",
  quotes: "> quote\n>\n> - in list\n>\n> more",
  callout: "> [!NOTE]\n> Mind the **gap**.\n>\n> - one",
  "a callout with a list": "> [!WARNING]\n>\n> - one",
  code: "```ts\nconst a = `x`;\n\nif (a < b) {}\n```",
  "code about code": '````md title="x"\n```js\nx\n```\n````',
  table: `| A | B |\n| :- | -: |\n| a \\| b | **c** |\n| \`x\\|y\` | [l](${PAGE}) |`,
  rule: "a\n\n---\n\nb",
  breaks: "line one\\\nline two",
  images: '![Alt](https://e.example/a.png "T")',
  escapes: "1\\. not a list\n\n\\# not a heading\n\n\\- not a bullet\n\n\\[x]\\(y) & \\&amp; ©",
  languages: "Grüße 👩‍💻 :smile: 日本**語**だ",
  spaces: "a  b\n\n**bold** text",
  dollars: "costs $5 and $6",
  empty: "",
};

/** The editor shows these, or parts of them, as they are written. */
const asWritten = {
  html: "text <b>bold</b> <script>x</script>\n\n<div>\n  block\n</div>",
  "html in a list": "- a\n\n  <div>\n    x\n  </div>\n\n- b",
  "html in a table": '| a |\n| - |\n| <i title="x\\|y">z</i> |',
  footnotes: "Claim[^1].\n\n[^1]: Source.\n\n    More of it.",
  references: "[a][1] ![b][1] [1]\n\n[1]: https://e.example 'Title'",
};

/** Layout that only stays because untouched text is never written again. */
const layout = {
  "other markers": "* a\n* b\n\n+ c\n\n__bold__ _it_\n\nTitle\n===\n\n***",
  "soft breaks": "a\nb  \nc",
  "many empty lines": "\n\na\n\n\n\nb\n\n",
  "indented code": "a\n\n    code\n      more\n\nb",
  "windows line ends": "# A\r\n\r\nb\r\nc\r\n",
  "a wide table": "| A   | B   |\n|-----|:---:|\n| a   | b   |\n| c |",
  entities: "&copy; &amp; &#x41;",
  "odd callout": "> [!note]  \n> x",
};

const all = Object.entries({ ...modelled, ...asWritten, ...layout });

describe("a page in the editor", () => {
  it("saves the very same text when nothing was edited", () => {
    const text = "\n\na\n\n\n\nb\n\n";
    const source = read(text);
    expect(writeMarkdown(source, source.doc)).toBe(text);
  });

  it.each(all)("keeps %s to the letter beside an edit", (_, text) => {
    read(text).doc.check();
    const added = edit(text, (blocks) => [paragraph("Added"), ...blocks]);
    expect(added).toBe(text.trim() ? `Added\n\n${text.replace(/^\n+/u, "")}` : "Added");
  });

  it.each(Object.entries({ ...modelled, ...asWritten }))(
    "writes %s again with the same meaning",
    (_, text) => {
      const { doc } = read(text);
      const written = toMarkdown(doc);
      expect(meaning(written)).toEqual(meaning(text));
      expect(read(written).doc.toJSON()).toEqual(doc.toJSON());
    },
  );

  it.each(Object.entries(modelled))("writes %s the way it was written", (_, text) => {
    expect(toMarkdown(read(text).doc)).toBe(text);
  });

  it("moves spaces and breaks out of marks and off the ends of a paragraph", () => {
    const bold = schema.marks.bold!.create();
    const br = schema.nodes.hardBreak!.create();
    const line = [schema.text(" "), schema.text("a ", [bold]), schema.text("b "), br];
    expect(
      toMarkdown(schema.topNodeType.create(null, schema.nodes.paragraph!.create(null, line))),
    ).toBe("**a** b");
  });

  it("keeps lists and indented text apart from what is put beside them", () => {
    expect(edit("- a\n\ntext\n\n- b", ([a, , b]) => [a!, b!])).toBe("- a\n\n* b");
    expect(edit("text\n\n    code\n\n- a", ([, code, list]) => [list!, code!])).toBe(
      "- a\n\n```\ncode\n```",
    );
    expect(edit("```\nnever closed", (blocks) => [...blocks, paragraph("After")])).toBe(
      "```\nnever closed\n```\n\nAfter",
    );
  });

  it("does not take text that would freeze or crash the browser", () => {
    for (const text of [">".repeat(5000) + " x", "*".repeat(900) + "a" + "*".repeat(900)]) {
      expect(readMarkdown(schema, text) === null).toBe(true);
    }
  });
});

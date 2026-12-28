import { Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import type { Mark, Node as DocNode, Schema } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { pastedIssue } from "@/lib/issues";
import { pastedPage } from "@/lib/pages";
import { readMarkdown } from "./markdown.ts";
import { tableAround } from "./tables.ts";

const isBlock = "p,div,ul,ol,li,h1,h2,h3,h4,h5,h6,blockquote,pre,table,br";

/** Repairs what other programs put on the clipboard before the editor reads it. */
export function tidyPasted(html: string): string {
  if (!/<table|docs-internal-guid/iu.test(html)) {
    return html;
  }
  const { body } = new DOMParser().parseFromString(html, "text/html");
  // Google Docs wraps everything it copies in a bold element that is not bold.
  for (const wrapper of body.querySelectorAll('b[id^="docs-internal-guid"]')) {
    wrapper.replaceWith(...wrapper.childNodes);
  }
  for (const cell of body.querySelectorAll("td,th")) {
    for (const block of [...cell.querySelectorAll(isBlock)].toReversed()) {
      block.replaceWith(" ", ...block.childNodes, " ");
    }
  }
  return body.innerHTML;
}

/** One line of a spreadsheet file. Quotes hold commas and doubled quotes together. */
function valuesOf(line: string): Array<string> {
  const values = `,${line}`.matchAll(/,(?:"((?:[^"]|"")*)"|([^,]*))/gu);
  return [...values].map(([, quoted, plain = ""]) =>
    (quoted?.replaceAll('""', '"') ?? plain).trim(),
  );
}

const isEven = (rows: Array<Array<string>>) => {
  const width = rows[0]?.length ?? 0;
  return rows.length > 1 && width > 1 && rows.every(({ length }) => length === width);
};

/** The rows of tab- or comma-separated text, or null for any other. */
export function rowsOf(text: string): Array<Array<string>> | null {
  const lines = text.trim().split(/\r\n?|\n/u);
  const tabs = lines.map((line) => line.split("\t"));
  if (isEven(tabs)) {
    return tabs;
  }
  const commas = lines.map(valuesOf);
  // Two lines with one comma each are more often a sentence than a table.
  return isEven(commas) && (commas.length > 2 || (commas[0]?.length ?? 0) > 2) ? commas : null;
}

const lineOf = (schema: Schema, words: string, marks: ReadonlyArray<Mark> = []) =>
  schema.node("paragraph", null, words ? schema.text(words, marks) : undefined);

function tableOf(schema: Schema, rows: Array<Array<string>>) {
  return schema.node(
    "table",
    null,
    rows.map((row, index) =>
      schema.node(
        "tableRow",
        null,
        row.map((value) =>
          schema.node(index === 0 ? "tableHeader" : "tableCell", null, lineOf(schema, value)),
        ),
      ),
    ),
  );
}

const isPlain = ({ type, children }: DocNode) =>
  type.name === "paragraph" &&
  children.every((node) =>
    node.isText ? node.marks.length === 0 : node.type.name === "writtenInline",
  );

const isOpen = (node?: DocNode) => (node?.type.name === "paragraph" ? 1 : 0);

/** Blocks for text that uses Markdown, or null for plain words, which keep their lines. */
function fromMarkdown(schema: Schema, text: string): Slice | null {
  const read = readMarkdown(schema, text);
  const blocks = [...(read?.blocks.keys() ?? [])];
  if (blocks.every(isPlain)) {
    return null;
  }
  return new Slice(Fragment.from(blocks), isOpen(blocks[0]), isOpen(blocks.at(-1)));
}

/** The words of a slice in one line, for a cell. */
export function oneLine({ content }: Slice, schema: Schema): Fragment {
  const words: Array<DocNode> = [];
  content.descendants((node) => {
    if (node.isTextblock && words.length > 0) {
      words.push(schema.text(" "));
    }
    if (node.isInline) {
      words.push(node.type.name === "hardBreak" ? schema.text(" ") : node);
    }
  });
  return Fragment.from(words);
}

/** Whether it holds rows. Single cells are lines the editor wrapped to fit them into a table. */
function hasRows({ content }: Slice) {
  let isFound = false;
  content.descendants((node) => {
    isFound ||= node.type.name === "tableRow";
    return !isFound;
  });
  return isFound;
}

export const Paste = Extension.create({
  name: "pasteText",
  priority: 250,

  addProseMirrorPlugins() {
    const { schema } = this.editor;
    return [
      new Plugin({
        props: {
          transformPastedHTML: tidyPasted,
          clipboardTextParser: (text, $context, isAsIs) => {
            const lines = text.split(/(?:\r\n?|\n)+/u);
            return (
              (isAsIs ? null : fromMarkdown(schema, text)) ??
              new Slice(
                Fragment.from(lines.map((line) => lineOf(schema, line, $context.marks()))),
                1,
                1,
              )
            );
          },
          handlePaste: (view, { clipboardData }, slice) => {
            const { selection, tr } = view.state;
            if (selection.$from.parent.type.spec.code) {
              return false;
            }
            const text = clipboardData?.getData("text/plain") ?? "";
            const [number, pageId] = [pastedIssue(text, location), pastedPage(text, location)];
            const node = number
              ? schema.node("issueLink", { issueNumber: number })
              : pageId && schema.node("pageLink", { pageId });
            if (node && selection.empty) {
              view.dispatch(tr.replaceSelectionWith(node).scrollIntoView());
              return true;
            }
            if (tableAround(selection)) {
              if (hasRows(slice)) {
                return false;
              }
              const words = oneLine(slice, schema);
              view.dispatch(tr.replaceSelection(new Slice(words, 0, 0)).scrollIntoView());
              return true;
            }
            const rows = clipboardData?.getData("text/html") ? null : rowsOf(text);
            if (rows) {
              view.dispatch(tr.replaceSelectionWith(tableOf(schema, rows)).scrollIntoView());
            }
            return rows !== null;
          },
        },
      }),
    ];
  },
});

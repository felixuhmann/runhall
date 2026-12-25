import { Extension } from "@tiptap/core";
import type { Node as DocNode, ResolvedPos } from "@tiptap/pm/model";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { attributesOf } from "./schema.ts";

export type Align = "left" | "center" | "right";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    tables: {
      exitTable: () => ReturnType;
      sortRows: (direction: "asc" | "desc") => ReturnType;
      clearCells: () => ReturnType;
      alignColumn: (align: Align) => ReturnType;
    };
  }
}

export function tableAround({ $from }: { $from: ResolvedPos }) {
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === "table") {
      const isInRow = $from.depth > depth;
      return {
        node,
        pos: $from.before(depth),
        row: $from.index(depth),
        column: isInRow ? $from.index(depth + 1) : 0,
      };
    }
  }
  return null;
}

const number = /^-?[\d.,]+$/u;

function compare(a: string, b: string): number {
  if (number.test(a) && number.test(b)) {
    return Number.parseFloat(a.replaceAll(",", "")) - Number.parseFloat(b.replaceAll(",", ""));
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** The first row of a Markdown table is its header, and a column has one alignment. */
function tidy(table: DocNode, start: number, tr: Transaction) {
  const { nodes } = table.type.schema;
  const aligns = table.firstChild?.children.map((cell) => attributesOf(cell).align);
  table.forEach((row, rowOffset, rowIndex) => {
    const type = nodes[rowIndex === 0 ? "tableHeader" : "tableCell"];
    row.forEach((cell, offset, column) => {
      const align = aligns?.[column] ?? null;
      if (cell.type !== type || attributesOf(cell).align !== align) {
        tr.setNodeMarkup(start + 1 + rowOffset + 1 + offset, type, { ...cell.attrs, align });
      }
    });
  });
}

function tidyTables(_: unknown, before: EditorState, after: EditorState) {
  if (before.doc.eq(after.doc)) {
    return null;
  }
  const { tr } = after;
  after.doc.descendants((node, pos) => {
    if (node.type.name === "table") {
      tidy(node, pos, tr);
    }
    return !node.isTextblock && node.type.name !== "table";
  });
  return tr.docChanged ? tr : null;
}

const isCell = ({ type }: DocNode) => type.name === "tableCell" || type.name === "tableHeader";

export const Tables = Extension.create({
  name: "tables",
  priority: 200,

  addCommands: () => ({
    exitTable:
      () =>
      ({ tr, dispatch, state }) => {
        const table = tableAround(state.selection);
        if (table && dispatch) {
          const after = table.pos + table.node.nodeSize;
          if (tr.doc.resolve(after).nodeAfter?.type.name !== "paragraph") {
            tr.insert(after, state.schema.node("paragraph"));
          }
          tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
        }
        return table !== null;
      },

    sortRows:
      (direction) =>
      ({ tr, dispatch, state }) => {
        const table = tableAround(state.selection);
        if (!table || table.node.childCount < 3) {
          return false;
        }
        const { node, pos, column } = table;
        const [header, ...rows] = node.children;
        if (dispatch && header) {
          const words = (row: DocNode) => row.maybeChild(column)?.textContent.trim() ?? "";
          const sorted = rows.toSorted(
            (a, b) => compare(words(a), words(b)) * (direction === "asc" ? 1 : -1),
          );
          const { from } = state.selection;
          tr.replaceWith(
            pos,
            pos + node.nodeSize,
            node.type.create(node.attrs, [header, ...sorted]),
          );
          tr.setSelection(TextSelection.near(tr.doc.resolve(from)));
        }
        return true;
      },

    clearCells:
      () =>
      ({ tr, dispatch, state }) => {
        const cells: Array<{ from: number; to: number }> = [];
        for (const { $from, $to } of state.selection.ranges) {
          state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
            if (isCell(node)) {
              cells.push({ from: pos + 1, to: pos + node.nodeSize - 1 });
            }
            return !isCell(node);
          });
        }
        if (dispatch) {
          for (const { from, to } of cells.toSorted((a, b) => b.from - a.from)) {
            tr.replaceWith(from, to, state.schema.node("paragraph"));
          }
        }
        return cells.length > 0;
      },

    alignColumn:
      (align) =>
      ({ tr, dispatch, state }) => {
        const table = tableAround(state.selection);
        const header = table?.node.firstChild;
        if (header && dispatch) {
          let pos = table.pos + 2;
          for (const cell of header.children.slice(0, table.column)) {
            pos += cell.nodeSize;
          }
          const { attrs } = header.child(table.column);
          const isSet = attributesOf({ attrs }).align === align;
          tr.setNodeMarkup(pos, null, { ...attrs, align: isSet ? null : align });
        }
        return table !== null;
      },
  }),

  addKeyboardShortcuts() {
    /** A cell holds one line, so Enter goes to the row below and leaves after the last. */
    const nextRow = () => {
      const { state, commands } = this.editor;
      const table = tableAround(state.selection);
      if (!table) {
        return false;
      }
      if (table.row === table.node.childCount - 1) {
        return commands.exitTable();
      }
      let pos = table.pos + 1;
      for (const row of table.node.children.slice(0, table.row + 1)) {
        pos += row.nodeSize;
      }
      for (const cell of table.node.child(table.row + 1).children.slice(0, table.column)) {
        pos += cell.nodeSize;
      }
      return commands.setTextSelection(pos + 3);
    };
    return {
      Enter: nextRow,
      "Shift-Enter": nextRow,
      "Mod-Enter": () => this.editor.commands.exitTable(),
    };
  },

  addProseMirrorPlugins: () => [new Plugin({ appendTransaction: tidyTables })],
});

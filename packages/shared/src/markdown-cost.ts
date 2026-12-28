/**
 * Bounds on what makes the Markdown parser or the browser take far longer than the length of a text
 * suggests. At each bound a page appears within about a second, or a few at worst. A list of 4,000
 * short items stays inside them, and so does a table of 2,000 rows and 10 columns.
 */
const LIMIT = {
  /** Width of the markers and spaces before the words of a line. Deeper nesting overflows the stack. */
  indent: 200,
  /** Lines, plus the quotes and list items they open. */
  blocks: 8000,
  /** Table cells, with those the parser adds to short rows. */
  cells: 20_000,
  /** Marks in a paragraph times its length, because the parser may search all of it for each one. */
  search: 50_000_000,
};

/** Where a paragraph always ends: at an empty line, a list item or a heading. */
const paragraphEnd = /\n(?=[\t ]*\n| {0,3}(?:[-+*][\t ]+[^\t\n ]|#{1,6}[\t ]))/u;
const nesting = /^(?:[\t >]|[-+*](?=[\t ]|$)|\d{1,9}[.)](?=[\t ]|$)|\[\^[^\]\t ]+\]:)+/u;
const tableRule = /^[\t >|:-]+$/u;

/** Emphasis, brackets, and starts of HTML comments that may have no end. */
const mark = /[*_~[\]]|<[!?]/gu;
/** Hides the start of code from its end, which makes the parser look for the end again and again. */
const escapedCode = /\\`/gu;
/** What can end an address. For each mark in it, the parser looks through the rest. */
const trail = /(?:[!"')*,.:;?\]_~]|&[a-z]+;)+/giu;

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** Whether a text can be shown as Markdown without freezing the page. Takes one pass over it. */
export function isQuickToRender(text: string): boolean {
  let blocks = 0;
  let cells = 0;
  let search = 0;
  for (const paragraph of text.split(paragraphEnd)) {
    const lines = paragraph.split("\n");
    let columns = 0;
    for (const line of lines) {
      const [prefix = ""] = nesting.exec(line) ?? [];
      if (prefix.length + 3 * count(prefix, /\t/gu) > LIMIT.indent) {
        return false;
      }
      blocks += 1 + count(prefix, /[->*+.)[]/gu);
      if (tableRule.test(line)) {
        columns = Math.max(columns, count(line, /\|/gu));
      }
    }
    cells += columns * lines.length;
    search += (count(paragraph, mark) + 5 * count(paragraph, escapedCode)) * paragraph.length;
    for (const [run] of paragraph.matchAll(trail)) {
      search += run.length ** 2;
    }
  }
  return blocks <= LIMIT.blocks && cells <= LIMIT.cells && search <= LIMIT.search;
}

interface Tree {
  type: string;
  children?: Array<Tree>;
}

/** Browsers differ in how deep a page they can lay out. This is well within all of them. */
const DEEPEST = 300;

/** Fails for emphasis or images nested too deeply, which only parsing can tell. */
export function limitDepth() {
  return (tree: Tree) => {
    let level: Array<Tree> = [tree];
    for (let depth = 0; level.length > 0; depth += 1) {
      if (depth > DEEPEST) {
        throw new Error("This text is nested too deeply");
      }
      level = level.flatMap(({ children = [] }) => children);
    }
  };
}

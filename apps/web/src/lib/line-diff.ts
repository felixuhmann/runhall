export interface Line {
  kind: "same" | "removed" | "added";
  text: string;
}

/** Longer middles count as replaced as a whole, because comparing them would take too long. */
const LIMIT = 2000;

/** The end of the last line is no line of its own. */
const linesOf = (text: string) => (text === "" ? [] : text.replace(/\n$/u, "").split("\n"));
const as = (kind: Line["kind"], lines: Array<string>) => lines.map((text) => ({ kind, text }));

/** The lines of both texts in order, with as many of them the same as possible. */
export function lineDiff(before: string, after: string): Array<Line> {
  const [old, next] = [linesOf(before), linesOf(after)];
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) {
    start++;
  }
  let end = 0;
  while (
    end < old.length - start &&
    end < next.length - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end++;
  }
  return [
    ...as("same", old.slice(0, start)),
    ...middle(old.slice(start, old.length - end), next.slice(start, next.length - end)),
    ...as("same", old.slice(old.length - end)),
  ];
}

function middle(old: Array<string>, next: Array<string>): Array<Line> {
  if (old.length > LIMIT || next.length > LIMIT) {
    return [...as("removed", old), ...as("added", next)];
  }
  // How many lines can stay the same from here to the end of both.
  const width = next.length + 1;
  const kept = new Uint16Array((old.length + 1) * width);
  const at = (i: number, j: number) => kept[i * width + j] ?? 0;
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      kept[i * width + j] =
        old[i] === next[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const lines: Array<Line> = [];
  let [i, j] = [0, 0];
  while (i < old.length || j < next.length) {
    const [mine, yours] = [old[i], next[j]];
    if (mine !== undefined && mine === yours) {
      lines.push({ kind: "same", text: mine });
      i++;
      j++;
    } else if (mine !== undefined && (yours === undefined || at(i + 1, j) >= at(i, j + 1))) {
      lines.push({ kind: "removed", text: mine });
      i++;
    } else if (yours !== undefined) {
      lines.push({ kind: "added", text: yours });
      j++;
    }
  }
  return lines;
}

/** How many unchanged lines stay beside a change, so that people see where it is. */
const CONTEXT = 3;

/** Leaves out what is far from any change. A number says how many lines are missing there. */
export function nearChanges(lines: Array<Line>): Array<Line | number> {
  const changes = lines.flatMap(({ kind }, index) => (kind === "same" ? [] : [index]));
  const shown: Array<Line | number> = [];
  let [next, left] = [0, 0];
  for (const [index, line] of lines.entries()) {
    while ((changes[next] ?? Infinity) < index - CONTEXT) {
      next++;
    }
    if (Math.abs((changes[next] ?? Infinity) - index) <= CONTEXT) {
      if (left > 0) {
        shown.push(left);
        left = 0;
      }
      shown.push(line);
    } else {
      left++;
    }
  }
  return left > 0 ? [...shown, left] : shown;
}

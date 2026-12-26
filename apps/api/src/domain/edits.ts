/** Puts `new` in the place of `old`. An empty `old` adds a line at the end. */
export interface Edit {
  old: string;
  new: string;
}

/** Why none of the edits was made. `edit` counts from 1. */
export type EditRefusal =
  | { reason: "missing" | "empty"; edit: number }
  | { reason: "repeated"; edit: number; times: number }
  | { reason: "overlapping"; edit: number; other: number };

interface Range {
  edit: number;
  start: number;
  end: number;
  text: string;
}

/**
 * Models copy these marks in their plain form. One character stands for one, so that a place in the
 * folded text is the same place in the text.
 */
const fold = (text: string) =>
  text
    .replaceAll(/[\u2018\u2019\u201A\u201B]/gu, "'")
    .replaceAll(/[\u201C\u201D\u201E\u201F]/gu, '"')
    .replaceAll(/[\u2010-\u2015\u2212]/gu, "-")
    .replaceAll(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu, " ");

/** Matches that overlap count each: "00" occurs twice in "1000", and either could be meant. */
function placesOf(text: string, wanted: string): Array<number> {
  const places: Array<number> = [];
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    places.push(at);
  }
  return places;
}

/** Whole lines go together with their line break, so that no empty line stays in their place. */
function withLineBreak(text: string, start: number, end: number) {
  const isWhole =
    (start === 0 || text[start - 1] === "\n") && (end === text.length || text[end] === "\n");
  if (!isWhole) {
    return { start, end };
  }
  return end < text.length ? { start, end: end + 1 } : { start: Math.max(0, start - 1), end };
}

/**
 * Makes all edits or none. Each `old` has to occur exactly once in the text as it is before any of
 * them, so their order changes nothing but the order of added lines.
 */
export function applyEdits(
  text: string,
  edits: ReadonlyArray<Edit>,
): { text: string } | { refusal: EditRefusal } {
  const ranges: Array<Range> = [];
  const added: Array<string> = [];
  for (const [index, { old, new: next }] of edits.entries()) {
    const edit = index + 1;
    if (old === "") {
      if (next === "") {
        return { refusal: { reason: "empty", edit } };
      }
      added.push(next);
      continue;
    }
    const exact = placesOf(text, old);
    const places = exact.length > 0 ? exact : placesOf(fold(text), fold(old));
    const [start] = places;
    if (start === undefined) {
      return { refusal: { reason: "missing", edit } };
    }
    if (places.length > 1) {
      return { refusal: { reason: "repeated", edit, times: places.length } };
    }
    ranges.push({ edit, start, end: start + old.length, text: next });
  }

  ranges.sort((one, other) => one.start - other.start);
  let changed = "";
  let from = 0;
  for (const [index, range] of ranges.entries()) {
    const before = ranges[index - 1];
    if (before && range.start < before.end) {
      return { refusal: { reason: "overlapping", edit: before.edit, other: range.edit } };
    }
    const { start, end } = range.text === "" ? withLineBreak(text, range.start, range.end) : range;
    // The line before may have been removed too and have taken the line break between them.
    changed += text.slice(from, Math.max(from, start)) + range.text;
    from = Math.max(from, end);
  }
  changed += text.slice(from);
  for (const line of added) {
    changed += (changed === "" || changed.endsWith("\n") ? "" : "\n") + line;
  }
  return { text: changed };
}

/** What the model is told. `place` is where the passages should have been. */
export function explainRefusal(refusal: EditRefusal, place: "page" | "note"): string {
  const { edit } = refusal;
  switch (refusal.reason) {
    case "missing":
      return `The old text of edit ${edit} is not in the ${place}, which may have changed since you read it.`;
    case "empty":
      return `Edit ${edit} has neither an old nor a new text.`;
    case "repeated":
      return `The old text of edit ${edit} occurs ${refusal.times} times in the ${place}. Take a longer passage that occurs once.`;
    case "overlapping":
      return `Edits ${edit} and ${refusal.other} change the same passage. Make them one edit.`;
  }
}

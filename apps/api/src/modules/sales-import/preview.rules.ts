import { formatMoney, formatNumber } from "@company/shared";
import type { Currency, ImportPreview, LeftOutReason, SalesKind } from "@company/shared";
import { isMoney } from "./columns.rules.ts";
import type { Column } from "./columns.rules.ts";
import type { StageOf } from "./deals.rules.ts";
import type { Draft, Outcomes } from "./rows.rules.ts";
import { sayDay } from "./sales-import.text.ts";
import { byName, fill, keyOf } from "./subjects.rules.ts";
import type { ImportWorld, Subject } from "./subjects.rules.ts";

const ROWS_SHOWN = 20;
const EXAMPLE_LENGTH = 200;

/** Gives everyone what their rows say. Later rows of the same one repeat it. */
export function fillIn(drafts: Array<Draft>, outcomes: Outcomes, kind: SalesKind) {
  const seen = new Set<Subject>();
  const leftOut = new Map<LeftOutReason, Array<number>>();
  let repeatedCount = 0;
  for (const draft of drafts) {
    const outcome = outcomes.get(draft) ?? "empty";
    if (typeof outcome === "string") {
      const rows = leftOut.get(outcome) ?? [];
      rows.push(draft.row.number);
      leftOut.set(outcome, rows);
      continue;
    }
    repeatedCount += seen.has(outcome) ? 1 : 0;
    seen.add(outcome);
    if (kind === "company") {
      outcome.relationship ??= draft.relationship;
    }
    fill(outcome, { ...draft.adds, emails: new Set() });
  }
  return { seen: [...seen], leftOut, repeatedCount };
}

/** How an example is understood, for amounts, numbers and days. */
function readAs(column: Column, example: string | null, currency: Currency): string | null {
  if (example === null) {
    return null;
  }
  const number = column.readNumber?.(example) ?? null;
  if (number !== null) {
    return isMoney(column) ? formatMoney(number, currency) : formatNumber(number);
  }
  const day = column.readDay?.(example) ?? null;
  return day && sayDay(day);
}
export const columnsShown = (
  columns: Array<Column>,
  currency: Currency,
): ImportPreview["columns"] =>
  columns.map((column) => {
    const example = column.cells[0] ?? null;
    return {
      name: column.name,
      example: example?.slice(0, EXAMPLE_LENGTH) ?? null,
      readAs: readAs(column, example, currency),
      to: column.to,
      newFields: column.newFields,
    };
  });
export const ignoredShown = (columns: Array<Column>): ImportPreview["ignored"] =>
  columns.flatMap(({ name, ignored }) =>
    ignored
      ? {
          column: name,
          count: ignored.count,
          example: ignored.example.slice(0, EXAMPLE_LENGTH),
        }
      : [],
  );
export const leftOutShown = (
  leftOut: Map<LeftOutReason, Array<number>>,
): ImportPreview["leftOut"] =>
  [...leftOut].map(([reason, rows]) => ({
    reason,
    count: rows.length,
    rows: rows.slice(0, ROWS_SHOWN),
  }));

/** The words of the file that name none of our stages, with the one that was chosen for each. */
export function unknownStages(
  drafts: Array<Draft>,
  stages: ImportWorld["stages"],
  stageOf: StageOf,
): ImportPreview["stages"] {
  const named = byName(stages);
  const written = drafts.flatMap(({ stage }) => (stage === null || named(stage) ? [] : stage));
  return [...Map.groupBy(written, keyOf).values()].flatMap(([name, ...others]) =>
    name === undefined ? [] : { name, count: others.length + 1, to: stageOf(name) },
  );
}

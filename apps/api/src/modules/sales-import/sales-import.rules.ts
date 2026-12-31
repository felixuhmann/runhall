import { formatMoney, formatNumber } from "@company/shared";
import type {
  CsvTable,
  ImportPreview,
  LeftOutReason,
  SalesField,
  SalesKind,
} from "@company/shared";
import { isMoney, readColumns } from "./columns.rules.ts";
import type { Column } from "./columns.rules.ts";
import { companyBook, matchCompanies } from "./companies.rules.ts";
import { matchContacts } from "./contacts.rules.ts";
import { matchDeals, stageFinder } from "./deals.rules.ts";
import { draftOf, namedIn, whyUnnamed } from "./rows.rules.ts";
import type { Outcomes } from "./rows.rules.ts";
import { sayDay } from "./sales-import.text.ts";
import { byName, fill, isFilled, keyOf, subjectOf } from "./subjects.rules.ts";
import type { ImportWorld, Subject } from "./subjects.rules.ts";

export interface ImportChoice {
  kind: SalesKind;
  /** Null guesses from the header. */
  columns: Array<string | null> | null;
  stages: Record<string, string>;
}
export interface ImportPlan {
  preview: Omit<ImportPreview, "file">;
  /** The new ones, and those that get something. */
  subjects: Array<Subject>;
  fields: Array<SalesField>;
}

const ROWS_SHOWN = 20;

/** What an import would do. Null when a column cannot go where it should. It writes nothing. */
export function planImport(
  table: CsvTable,
  choice: ImportChoice,
  world: ImportWorld,
  newId: () => string,
): ImportPlan | null {
  const { kind } = choice;
  const read = readColumns(table, choice, world.fields, newId);
  if (!read) {
    return null;
  }
  const { columns, made } = read;
  const named = namedIn(world);
  const drafts = table.rows.map((row) => draftOf(row, columns, named));
  const book = companyBook(world.companies, newId);
  const outcomes: Outcomes = new Map();
  const stageOf = stageFinder(world.stages, choice.stages);
  const contacts = world.contacts.map((row) => subjectOf("contact", row));
  for (const draft of drafts) {
    const reason = whyUnnamed(draft, kind);
    if (reason) {
      outcomes.set(draft, reason);
    }
  }
  const usable = drafts.filter((draft) => !outcomes.has(draft));
  const match = {
    company: () => matchCompanies(usable, book),
    contact: () => matchContacts(usable, contacts, book, newId),
    deal: () => matchDeals(usable, { deals: world.deals, contacts }, book, stageOf, newId),
  }[kind];
  for (const [draft, outcome] of match()) {
    outcomes.set(draft, outcome);
  }

  const seen = new Set<Subject>();
  const leftOut = new Map<LeftOutReason, Array<number>>();
  const count = { new: 0, known: 0, repeated: 0 };
  for (const draft of drafts) {
    const outcome = outcomes.get(draft) ?? "empty";
    if (typeof outcome === "string") {
      const numbersOfRows = leftOut.get(outcome) ?? [];
      numbersOfRows.push(draft.row.number);
      leftOut.set(outcome, numbersOfRows);
      continue;
    }
    count[seen.has(outcome) ? "repeated" : outcome.isNew ? "new" : "known"] += 1;
    seen.add(outcome);
    if (kind === "company") {
      outcome.relationship ??= draft.relationship;
    }
    fill(outcome, { ...draft.adds, emails: new Set() });
  }

  const newCompanies = kind === "company" ? [] : book.all.filter(({ isNew }) => isNew);
  const usedCompanies = new Set(
    [...seen].flatMap(({ isNew, companyId }) => (isNew && companyId !== null ? companyId : [])),
  );
  const stageNamed = byName(world.stages);
  const unknownStages = new Map<string, { name: string; count: number }>();
  for (const { stage } of drafts) {
    if (stage !== null && !stageNamed(stage)) {
      const { name, count: before } = unknownStages.get(keyOf(stage)) ?? { name: stage, count: 0 };
      unknownStages.set(keyOf(stage), { name, count: before + 1 });
    }
  }
  const readAs = (column: Column, example: string | null) => {
    const amount = example === null ? null : (column.readNumber?.(example) ?? null);
    const date = example === null ? null : (column.readDay?.(example) ?? null);
    return amount !== null
      ? isMoney(column)
        ? formatMoney(amount, world.currency)
        : formatNumber(amount)
      : date && sayDay(date);
  };
  return {
    preview: {
      rowCount: table.rows.length,
      newCount: count.new,
      knownCount: count.known,
      repeatedCount: count.repeated,
      leftOutCount: [...leftOut.values()].flat().length,
      filledCount: [...seen].filter((it) => !it.isNew && isFilled(it)).length,
      companyCount: newCompanies.length,
      usedCompanyCount: usedCompanies.size,
      columns: columns.map((column) => {
        const example = column.cells[0] ?? null;
        return {
          name: column.name,
          example: example?.slice(0, 200) ?? null,
          readAs: readAs(column, example),
          to: column.to,
          newFields: column.newFields,
        };
      }),
      leftOut: [...leftOut].map(([reason, numbersOfRows]) => ({
        reason,
        count: numbersOfRows.length,
        rows: numbersOfRows.slice(0, ROWS_SHOWN),
      })),
      together: book.together(),
      stages: [...unknownStages.values()].map((it) => ({ ...it, to: stageOf(it.name) })),
      ignored: columns.flatMap(({ name, ignored: [example, ...others] }) =>
        example === undefined
          ? []
          : { column: name, count: others.length + 1, example: example.slice(0, 200) },
      ),
    },
    subjects: [
      ...book.all.filter((it) => kind !== "company" && (it.isNew || isFilled(it))),
      ...[...seen].filter((it) => it.isNew || isFilled(it)),
    ],
    fields: made,
  };
}

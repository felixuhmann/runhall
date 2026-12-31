import type { CsvTable, ImportPreview, SalesField, SalesKind } from "@company/shared";
import { readColumns } from "./columns.rules.ts";
import { companyBook, matchCompanies } from "./companies.rules.ts";
import { matchContacts } from "./contacts.rules.ts";
import { matchDeals, stageFinder } from "./deals.rules.ts";
import {
  columnsShown,
  fillIn,
  ignoredShown,
  leftOutShown,
  unknownStages,
} from "./preview.rules.ts";
import { draftOf, namedIn, whyUnnamed } from "./rows.rules.ts";
import type { Outcomes } from "./rows.rules.ts";
import { isFilled, keyOf, subjectOf } from "./subjects.rules.ts";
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
  /** The stage that each word of the file goes to, in the order of the file. */
  stages: Array<string | null>;
}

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

  const { seen, leftOut, repeatedCount } = fillIn(drafts, outcomes, kind);
  const newCompanies = kind === "company" ? [] : book.all.filter(({ isNew }) => isNew);
  const usedCompanies = new Set(
    seen.flatMap(({ isNew, companyId }) => (isNew && companyId !== null ? companyId : [])),
  );
  const newCount = seen.filter(({ isNew }) => isNew).length;
  const stageWords = new Set(drafts.flatMap(({ stage }) => (stage === null ? [] : keyOf(stage))));
  return {
    preview: {
      rowCount: table.rows.length,
      newCount,
      knownCount: seen.length - newCount,
      repeatedCount,
      leftOutCount: [...leftOut.values()].flat().length,
      filledCount: seen.filter((it) => !it.isNew && isFilled(it)).length,
      companyCount: newCompanies.length,
      usedCompanyCount: usedCompanies.size,
      columns: columnsShown(columns, world.currency),
      leftOut: leftOutShown(leftOut),
      together: book.together(),
      stages: unknownStages(drafts, world.stages, stageOf),
      ignored: ignoredShown(columns),
    },
    subjects: [
      ...book.all.filter((it) => kind !== "company" && (it.isNew || isFilled(it))),
      ...seen.filter((it) => it.isNew || isFilled(it)),
    ],
    fields: made,
    stages: [...stageWords].map(stageOf),
  };
}

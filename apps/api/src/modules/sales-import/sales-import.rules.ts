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
import { companiesOf, companyBook, companyOf, matchCompanies } from "./companies.rules.ts";
import { byAddress, matchContacts } from "./contacts.rules.ts";
import { draftOf, namedIn, whyUnnamed } from "./rows.rules.ts";
import type { Mention, Outcomes } from "./rows.rules.ts";
import { sayDay } from "./sales-import.text.ts";
import {
  byName,
  fill,
  isFilled,
  keyOf,
  newSubject,
  placeKey,
  subjectOf,
} from "./subjects.rules.ts";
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
  const stageNamed = byName(world.stages);
  const stageOf = (name: string | null) =>
    name === null
      ? null
      : (stageNamed(name)?.id ??
        world.stages.find(({ id }) => id === choice.stages[keyOf(name)])?.id ??
        null);

  const contacts = world.contacts.map((row) => subjectOf("contact", row));
  function placeDeals() {
    const usable = drafts.filter((draft) => {
      if (outcomes.has(draft)) {
        return false;
      }
      const { isNamed, domain, written } = companyOf(draft);
      // A deal of a company that is not there is new, and a new one needs a stage. One in a stage that
      // is none of ours can be won or lost, so it is nothing for an open deal either.
      const reason = !isNamed
        ? "no_company"
        : stageOf(draft.stage) || (draft.stage === null && book.lookUp(domain, written))
          ? null
          : "no_stage";
      if (reason) {
        outcomes.set(draft, reason);
      }
      return reason === null;
    });
    const places = companiesOf(usable, book);
    const known = new Map<string, Array<Subject>>();
    for (const deal of world.deals.toSorted(
      (one, other) => Number(one.isTrashed) - Number(other.isTrashed),
    )) {
      const key = placeKey(deal.name, deal.companyId);
      known.set(key, [...(known.get(key) ?? []), subjectOf("deal", deal)]);
    }
    const contactNamed = new Map<string, Array<Subject>>();
    for (const contact of contacts.filter(({ isTrashed }) => !isTrashed)) {
      const key = keyOf(contact.name);
      contactNamed.set(key, [...(contactNamed.get(key) ?? []), contact]);
    }
    const addresses = byAddress(contacts);
    /** By the address, or by a name that means only one, first of all at the company. */
    const contactIn = ({ column, text }: Mention, companyId: string) => {
      const same = contactNamed.get(keyOf(text)) ?? [];
      const [found, ...others] = same.some((it) => it.companyId === companyId)
        ? same.filter((it) => it.companyId === companyId)
        : same;
      const contact = addresses.get(keyOf(text)) ?? (others.length === 0 ? found : undefined);
      if (!contact || contact.isTrashed) {
        column.ignored.push(text);
        return null;
      }
      return contact.id;
    };
    for (const draft of usable) {
      const place = places.get(draft);
      if (!place || place.isTrashed) {
        outcomes.set(draft, "company_in_trash");
        continue;
      }
      const name = draft.name ?? "";
      const stageId = stageOf(draft.stage);
      // Two deals can have one name. The second row of a name is the second deal.
      const deal =
        known.get(placeKey(name, place.id))?.shift() ??
        (stageId === null
          ? "no_stage"
          : { ...newSubject(kind, newId(), name), stageId, companyId: place.id });
      if (deal === "no_stage" || deal.isTrashed) {
        outcomes.set(draft, deal === "no_stage" ? deal : "in_trash");
        continue;
      }
      outcomes.set(draft, deal);
      const { adds } = draft;
      for (const text of draft.contacts) {
        const id = contactIn(text, place.id);
        if (id !== null) {
          adds.contactIds.add(id);
          adds.values.mainContactId ??= id;
        }
      }
      const sentById = draft.sentBy && contactIn(draft.sentBy, place.id);
      if (sentById) {
        adds.values.sentById = sentById;
      }
    }
  }

  for (const draft of drafts) {
    const reason = whyUnnamed(draft, kind);
    if (reason) {
      outcomes.set(draft, reason);
    }
  }
  const usableDrafts = drafts.filter((draft) => !outcomes.has(draft));
  if (kind === "deal") {
    placeDeals();
  } else {
    const matched =
      kind === "company"
        ? matchCompanies(usableDrafts, book)
        : matchContacts(usableDrafts, contacts, book, newId);
    for (const [draft, outcome] of matched) {
      outcomes.set(draft, outcome);
    }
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

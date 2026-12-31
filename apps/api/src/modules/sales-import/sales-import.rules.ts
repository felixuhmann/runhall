import {
  dealSource,
  dealSourceName,
  domainOfEmails,
  domainOfWebsite,
  formatMoney,
  formatNumber,
  nameOfDomain,
  relationship,
  relationshipName,
  valueIn,
} from "@company/shared";
import type {
  CsvRow,
  CsvTable,
  FieldValue,
  ImportPreview,
  LeftOutReason,
  Relationship,
  SalesField,
  SalesKind,
} from "@company/shared";
import {
  isDomain,
  partsOf,
  readEmail,
  readLine,
  readPhone,
  readUrl,
  readYesNo,
} from "./cells.rules.ts";
import { isMoney, readColumns } from "./columns.rules.ts";
import type { Column } from "./columns.rules.ts";
import { sayDay } from "./sales-import.text.ts";
import {
  byName,
  fill,
  isFilled,
  keyOf,
  newSubject,
  nothing,
  placeKey,
  subjectOf,
} from "./subjects.rules.ts";
import type { Additions, ImportWorld, KnownRow, Subject, Values } from "./subjects.rules.ts";

/** What one row says, after everything that cannot be used was left out. */
interface Draft {
  row: CsvRow;
  name: string | null;
  isNameLong: boolean;
  relationship: Relationship | null;
  /** As written in the file. */
  stage: string | null;
  company: string | null;
  companyWebsite: string | null;
  contacts: Array<{ column: Column; text: string }>;
  sentBy: { column: Column; text: string } | null;
  adds: Additions;
}

const wordOf = <Value extends string>(names: Record<Value, string>, values: ReadonlyArray<Value>) =>
  byName(values.map((value) => ({ value, name: names[value] })));

const relationshipNamed = wordOf(relationshipName, relationship.options);
const sourceNamed = wordOf(dealSourceName, dealSource.options);
/** What HubSpot calls those that are no customers yet. */
const LEADS = new Set([
  "subscriber",
  "lead",
  "marketing qualified lead",
  "sales qualified lead",
  "opportunity",
]);
const readRelationship = (cell: string): Relationship | null =>
  LEADS.has(keyOf(cell)) ? "prospect" : (relationshipNamed(cell)?.value ?? null);

const addressIn = /[^\s<>(),;]+@[^\s<>(),;]+/gu;

const claim = <Key>(map: Map<Key, Subject>, key: Key, subject: Subject) => {
  if (!map.has(key)) {
    map.set(key, subject);
  }
};

/**
 * The companies of the workspace and of the file. One is known by its domain, or else by its name.
 * Those in Trash are known by their domain only.
 */
function companyBook(rows: Array<KnownRow>, newId: () => string) {
  const domains = new Map<string, Subject>();
  const names = new Map<string, Subject>();
  const all: Array<Subject> = [];
  /** How the file writes the name of each. */
  const written = new Map<Subject, Map<string, string>>();
  for (const row of rows) {
    const subject = subjectOf("company", row);
    all.push(subject);
    for (const domain of row.domains) {
      claim(domains, domain, subject);
    }
    if (!row.isTrashed) {
      claim(names, keyOf(row.name), subject);
    }
  }
  return {
    all,
    /** With `isOther`, one of the same name with another domain is another company. */
    lookUp: (domain: string | null, name: string | null, isOther = false): Subject | undefined => {
      const same = name === null ? undefined : names.get(keyOf(name));
      return (
        (domain === null ? undefined : domains.get(domain)) ??
        (isOther && domain !== null && same?.has.has("domain") ? undefined : same)
      );
    },
    create: (name: string): Subject => {
      const subject = newSubject("company", newId(), name);
      all.push(subject);
      return subject;
    },
    /** From now on this name and this domain are those of the company. */
    know: (subject: Subject, domain: string | null, name: string | null) => {
      if (domain !== null) {
        claim(domains, domain, subject);
        if (domains.get(domain) === subject && !subject.has.has("domain")) {
          fill(subject, { values: { domain } });
        }
      }
      if (name !== null) {
        claim(names, keyOf(name), subject);
        const said = written.get(subject) ?? new Map<string, string>();
        said.set(keyOf(name), said.get(keyOf(name)) ?? name);
        written.set(subject, said);
      }
    },
    together: (): ImportPreview["together"] => {
      const domainOf = new Map([...domains].map(([domain, holder]) => [holder, domain]));
      return [...written].flatMap(([subject, said]) => {
        const others = [...said.values()].filter((name) => keyOf(name) !== keyOf(subject.name));
        return others.length === 0
          ? []
          : { names: [subject.name, ...others], domain: domainOf.get(subject) ?? null };
      });
    },
  };
}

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

const domainOf = ({ name, adds: { values } }: Draft) =>
  values.website !== undefined
    ? domainOfWebsite(values.website)
    : name !== null && isDomain(name)
      ? domainOfWebsite(`https://${name}`)
      : null;
const fieldValueOf = (column: Column, field: SalesField, cell: string): FieldValue | null => {
  switch (field.type) {
    case "text":
      return readLine(cell);
    case "number": {
      const value = column.readNumber?.(cell) ?? null;
      return value === null ? null : (valueIn(field).safeParse(value).data ?? null);
    }
    case "date":
      return column.readDay?.(cell) ?? null;
    case "choice":
      return field.choices.find((it) => keyOf(it.name) === keyOf(cell))?.id ?? null;
  }
};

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
  const labelNamed = byName(world.labels);
  const memberNamed = byName([
    ...world.members,
    ...world.members.map(({ id, email }) => ({ id, name: email })),
  ]);
  function draftOf(row: CsvRow): Draft {
    const draft: Draft = {
      row,
      name: null,
      isNameLong: false,
      relationship: null,
      stage: null,
      company: null,
      companyWebsite: null,
      contacts: [],
      sentBy: null,
      adds: nothing(),
    };
    const { adds } = draft;
    const { values } = adds;
    const names: { first?: string; last?: string } = {};
    columns.forEach((column, index) => {
      const cell = row.cells[index] ?? "";
      if (cell === "") {
        return;
      }
      /** The first column that says it counts. */
      const set = <Key extends keyof Values>(key: Key, value: Values[Key] | null) => {
        if (value === null || value === undefined) {
          column.ignored.push(cell);
        } else {
          values[key] ??= value;
        }
      };
      const { field, property } = column;
      if (field) {
        const value = fieldValueOf(column, field, cell);
        if (value === null) {
          column.ignored.push(cell);
        } else if (!adds.fields.has(field.id)) {
          adds.fields.set(field.id, value);
        }
        return;
      }
      if (!property) {
        return;
      }
      switch (property) {
        case "name": {
          const name = readLine(cell);
          draft.isNameLong ||= name === null;
          draft.name ??= name;
          break;
        }
        case "firstName":
          names.first ??= readLine(cell) ?? "";
          break;
        case "lastName":
          names.last ??= readLine(cell) ?? "";
          break;
        case "company": {
          const name = readLine(cell);
          if (name === null) {
            column.ignored.push(cell);
          }
          draft.company ??= name;
          break;
        }
        case "companyWebsite": {
          const website = readUrl(cell);
          if (website === null) {
            column.ignored.push(cell);
          }
          draft.companyWebsite ??= website;
          break;
        }
        case "website":
        case "link":
          set(property, readUrl(cell));
          break;
        case "about":
        case "role":
          set(property, readLine(cell));
          break;
        case "phone":
          set(property, readPhone(cell));
          break;
        case "description":
          set(property, cell.replaceAll(/\r\n?/gu, "\n").slice(0, 100_000));
          break;
        case "owner":
          set("ownerId", memberNamed(cell)?.id ?? null);
          break;
        case "relationship": {
          const value = readRelationship(cell);
          if (value === null) {
            column.ignored.push(cell);
          }
          draft.relationship ??= value;
          break;
        }
        case "source":
          set("source", sourceNamed(cell)?.value ?? null);
          break;
        case "doNotContact": {
          const value = readYesNo(cell);
          if (value === null) {
            column.ignored.push(cell);
          } else if (value) {
            values.doNotContact = true;
          }
          break;
        }
        case "once":
        case "monthly": {
          const amount = column.readNumber?.(cell) ?? null;
          // Other tools write 0 for no value.
          if (amount !== 0) {
            set(property, amount !== null && amount <= 100_000_000_000 ? amount : null);
          }
          break;
        }
        case "closesOn":
          set("closesOn", column.readDay?.(cell) ?? null);
          break;
        case "email": {
          for (const part of partsOf(cell, /[;,\s]+/u)) {
            const address = readEmail(part);
            if (address === null) {
              column.ignored.push(part);
            } else {
              adds.emails.add(address);
            }
          }
          break;
        }
        case "label": {
          const parts = partsOf(cell, /[;|]/u).flatMap((part) =>
            labelNamed(part) ? [part] : partsOf(part, /,/u),
          );
          for (const part of parts) {
            const label = labelNamed(part);
            if (label) {
              adds.labelIds.add(label.id);
            } else {
              column.ignored.push(part);
            }
          }
          break;
        }
        case "stage":
          draft.stage ??= cell.slice(0, 200);
          break;
        case "contact":
          draft.contacts.push(
            ...(cell.match(addressIn) ?? partsOf(cell, /[;,]/u)).map((text) => ({ column, text })),
          );
          break;
        case "sentBy":
          draft.sentBy ??= { column, text: cell.match(addressIn)?.[0] ?? cell };
          break;
      }
    });
    const both = [names.first, names.last].filter(Boolean).join(" ");
    if (both !== "") {
      draft.name ??= readLine(both);
      draft.isNameLong ||= draft.name === null;
    }
    return draft;
  }

  const drafts = table.rows.map(draftOf);
  const book = companyBook(world.companies, newId);
  const outcomes = new Map<Draft, Subject | LeftOutReason>();
  const stageNamed = byName(world.stages);
  const stageOf = (name: string | null) =>
    name === null
      ? null
      : (stageNamed(name)?.id ??
        world.stages.find(({ id }) => id === choice.stages[keyOf(name)])?.id ??
        null);

  /** What the file says about the company of a contact or deal. */
  const companyOf = ({ company, companyWebsite, adds }: Draft) => ({
    name: company !== null && !isDomain(company) ? company : null,
    /** Also a name that is a domain. */
    written: company,
    domain:
      (companyWebsite && domainOfWebsite(companyWebsite)) ||
      (company !== null && isDomain(company) && domainOfWebsite(`https://${company}`)) ||
      domainOfEmails([...adds.emails]),
    website: companyWebsite,
    isNamed: company !== null || companyWebsite !== null,
  });
  /** First those with a name and a domain, so that every other row finds a company by either. */
  function placeAll(these: Array<Draft>): Map<Draft, Subject> {
    const places = new Map<Draft, Subject>();
    const isFull = (draft: Draft) => companyOf(draft).domain !== null && companyOf(draft).isNamed;
    for (const draft of [...these.filter(isFull), ...these.filter((it) => !isFull(it))]) {
      const { name, written, domain, website, isNamed } = companyOf(draft);
      const known = book.lookUp(domain, written);
      if (!known && !isNamed) {
        continue;
      }
      const place =
        known ??
        book.create(name ?? written ?? (domain === null ? (website ?? "") : nameOfDomain(domain)));
      if (known?.isNew && name !== null && isDomain(known.name)) {
        known.name = name;
      }
      if (!place.isTrashed) {
        book.know(place, domain, written);
        fill(place, { values: website === null ? {} : { website } });
      }
      places.set(draft, place);
    }
    return places;
  }
  function placeCompanies() {
    const usable = drafts.filter((draft) => !outcomes.has(draft));
    const ordered = [
      ...usable.filter((draft) => domainOf(draft) !== null),
      ...usable.filter((draft) => domainOf(draft) === null),
    ];
    for (const draft of ordered) {
      const domain = domainOf(draft);
      const known = book.lookUp(domain, draft.name, true);
      const website = draft.adds.values.website ?? "";
      const subject =
        known ?? book.create(draft.name ?? (domain === null ? website : nameOfDomain(domain)));
      if (known?.isTrashed) {
        outcomes.set(draft, "in_trash");
        continue;
      }
      book.know(subject, domain, draft.name);
      outcomes.set(draft, subject);
    }
  }

  const contacts = world.contacts.map((row) => subjectOf("contact", row));
  const addresses = new Map(
    contacts.flatMap((contact) =>
      [...contact.emails].map((address) => [address, contact] as const),
    ),
  );
  function placeContacts() {
    const usable = drafts.filter((draft) => !outcomes.has(draft));
    /** The first row that names the company of each. Later ones do not move them. */
    const toPlace = new Map<Subject, Draft>();
    for (const draft of usable) {
      const [first] = draft.adds.emails;
      if (first === undefined) {
        continue;
      }
      const found = [...draft.adds.emails].map((address) => addresses.get(address)).find(Boolean);
      if (found?.isTrashed) {
        outcomes.set(draft, "in_trash");
        continue;
      }
      const contact = found ?? newSubject(kind, newId(), draft.name ?? first);
      if (contact.isNew && contact.emails.has(contact.name) && draft.name !== null) {
        contact.name = draft.name;
      }
      outcomes.set(draft, contact);
      fill(contact, { emails: draft.adds.emails }, (address) => !addresses.has(address));
      for (const address of contact.adds.emails) {
        addresses.set(address, contact);
      }
      if (contact.companyId === null && (!toPlace.has(contact) || companyOf(draft).isNamed)) {
        const before = toPlace.get(contact);
        if (!before || !companyOf(before).isNamed) {
          toPlace.set(contact, draft);
        }
      }
    }
    const alone = usable.filter((draft) => draft.adds.emails.size === 0);
    const places = placeAll([...toPlace.values(), ...alone]);
    for (const [contact, draft] of toPlace) {
      const place = places.get(draft);
      if (place?.isTrashed) {
        for (const [it, outcome] of outcomes) {
          if (outcome === contact && contact.isNew) {
            outcomes.set(it, "company_in_trash");
          }
        }
      } else if (place) {
        contact.companyId = place.id;
        fill(contact, { values: { companyId: place.id } });
      }
    }
    const named = new Map<string, Subject>();
    for (const contact of [...contacts, ...toPlace.keys()]) {
      const key = placeKey(contact.name, contact.companyId);
      if (!contact.isTrashed && !named.has(key)) {
        named.set(key, contact);
      }
    }
    for (const draft of alone) {
      const place = places.get(draft);
      const name = draft.name ?? "";
      if (place?.isTrashed) {
        outcomes.set(draft, "company_in_trash");
        continue;
      }
      const key = placeKey(name, place?.id ?? null);
      const contact = named.get(key) ?? newSubject(kind, newId(), name);
      if (contact.isNew && place) {
        contact.companyId = place.id;
        fill(contact, { values: { companyId: place.id } });
      }
      named.set(key, contact);
      outcomes.set(draft, contact);
    }
  }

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
    const places = placeAll(usable);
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
    /** By the address, or by a name that means only one, first of all at the company. */
    const contactIn = ({ column, text }: { column: Column; text: string }, companyId: string) => {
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
    const { row, name, isNameLong, adds } = draft;
    const isNamed =
      name !== null ||
      (kind === "company" && adds.values.website !== undefined) ||
      (kind === "contact" && adds.emails.size > 0);
    if (!isNamed) {
      outcomes.set(
        draft,
        row.cells.every((cell) => cell === "") ? "empty" : isNameLong ? "long_name" : "no_name",
      );
    }
  }
  ({ company: placeCompanies, contact: placeContacts, deal: placeDeals })[kind]();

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

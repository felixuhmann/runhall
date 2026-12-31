import {
  domainOfEmails,
  domainOfWebsite,
  formatMoney,
  formatNumber,
  nameOfDomain,
} from "@company/shared";
import type {
  CsvTable,
  ImportPreview,
  LeftOutReason,
  SalesField,
  SalesKind,
} from "@company/shared";
import { isDomain } from "./cells.rules.ts";
import { isMoney, readColumns } from "./columns.rules.ts";
import type { Column } from "./columns.rules.ts";
import { draftOf, namedIn, whyUnnamed } from "./rows.rules.ts";
import type { Draft, Mention, Outcomes } from "./rows.rules.ts";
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
import type { ImportWorld, KnownRow, Subject } from "./subjects.rules.ts";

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
const isFull = (draft: Draft) => companyOf(draft).domain !== null && companyOf(draft).isNamed;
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

  /** First those with a name and a domain, so that every other row finds a company by either. */
  function placeAll(these: Array<Draft>): Map<Draft, Subject> {
    const places = new Map<Draft, Subject>();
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

import type { LeftOutReason } from "@company/shared";
import { ignore } from "./columns.rules.ts";
import { companiesOf, companyOf, fillCompanies } from "./companies.rules.ts";
import type { CompanyBook } from "./companies.rules.ts";
import { byAddress } from "./contacts.rules.ts";
import type { Draft, Mention, Outcomes } from "./rows.rules.ts";
import { byName, keyOf, newSubject, placeKey, subjectOf } from "./subjects.rules.ts";
import type { ImportWorld, KnownRow, Subject } from "./subjects.rules.ts";

/** The ID of the stage that a word of the file means, by its name or as someone chose. */
export type StageOf = (written: string | null) => string | null;
export function stageFinder(
  stages: ImportWorld["stages"],
  chosen: Record<string, string>,
): StageOf {
  const named = byName(stages);
  return (written) => {
    if (written === null) {
      return null;
    }
    const chosenId = chosen[keyOf(written)];
    return named(written)?.id ?? stages.find(({ id }) => id === chosenId)?.id ?? null;
  };
}

/**
 * A deal of a company that is not there is new, and a new one needs a stage. One in a stage that is
 * none of ours can be won or lost, so it is nothing for an open deal either.
 */
function whyNoDeal(draft: Draft, book: CompanyBook, stageOf: StageOf): LeftOutReason | null {
  const { isNamed, domain, written } = companyOf(draft);
  if (!isNamed) {
    return "no_company";
  }
  const canBeKnown = draft.stage === null && book.lookUp(domain, written) !== undefined;
  return stageOf(draft.stage) !== null || canBeKnown ? null : "no_stage";
}

/** Those of one name at one company in a row, the ones in Trash last. */
function dealsByName(rows: Array<KnownRow>) {
  const deals = rows
    .toSorted((one, other) => Number(one.isTrashed) - Number(other.isTrashed))
    .map((row) => subjectOf("deal", row));
  return Map.groupBy(deals, ({ name, companyId }) => placeKey(name, companyId));
}

/** Finds a contact by its address, or by a name that means only one, first of all at the company. */
function contactFinder(contacts: Array<Subject>) {
  const addresses = byAddress(contacts);
  const named = Map.groupBy(
    contacts.filter(({ isTrashed }) => !isTrashed),
    ({ name }) => keyOf(name),
  );
  return ({ column, text }: Mention, companyId: string): string | null => {
    const same = named.get(keyOf(text)) ?? [];
    const atCompany = same.filter((it) => it.companyId === companyId);
    const [found, ...others] = atCompany.length > 0 ? atCompany : same;
    const contact = addresses.get(keyOf(text)) ?? (others.length === 0 ? found : undefined);
    if (!contact || contact.isTrashed) {
      ignore(column, text);
      return null;
    }
    return contact.id;
  };
}

/** Which deal each row is, or why it is none. One is known by its name at its company. */
export function matchDeals(
  drafts: Array<Draft>,
  { deals, contacts }: { deals: Array<KnownRow>; contacts: Array<Subject> },
  book: CompanyBook,
  stageOf: StageOf,
  newId: () => string,
): Outcomes {
  const outcomes: Outcomes = new Map();
  const usable: Array<Draft> = [];
  for (const draft of drafts) {
    const reason = whyNoDeal(draft, book, stageOf);
    if (reason) {
      outcomes.set(draft, reason);
    } else {
      usable.push(draft);
    }
  }
  const companies = companiesOf(usable, book);
  const known = dealsByName(deals);
  const contactIn = contactFinder(contacts);
  for (const draft of usable) {
    const company = companies.get(draft);
    if (!company || company.isTrashed) {
      outcomes.set(draft, "company_in_trash");
      continue;
    }
    const name = draft.name ?? "";
    const stageId = stageOf(draft.stage);
    // Two deals can have one name. The second row of a name is the second deal.
    const found = known.get(placeKey(name, company.id))?.shift();
    if (found?.isTrashed) {
      outcomes.set(draft, "in_trash");
      continue;
    }
    if (!found && stageId === null) {
      outcomes.set(draft, "no_stage");
      continue;
    }
    outcomes.set(
      draft,
      found ?? { ...newSubject("deal", newId(), name), stageId, companyId: company.id },
    );
    const { values, contactIds } = draft.adds;
    for (const mention of draft.contacts) {
      const id = contactIn(mention, company.id);
      if (id !== null) {
        contactIds.add(id);
        values.mainContactId ??= id;
      }
    }
    const sentById = draft.sentBy && contactIn(draft.sentBy, company.id);
    if (sentById) {
      values.sentById = sentById;
    }
  }
  fillCompanies(companies, outcomes, book);
  return outcomes;
}
